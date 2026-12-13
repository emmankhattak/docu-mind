import logging
import os
import threading
from concurrent.futures import ThreadPoolExecutor

import fitz
import numpy as np
from sqlalchemy import delete, select

from .db import Session, Document, Chunk

logger = logging.getLogger(__name__)

EMBED_MODEL = "BAAI/bge-small-en-v1.5"
# Defaults to backend/.models (that's /app/.models inside Docker)
MODEL_CACHE = os.getenv("MODEL_CACHE") or os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".models"
)

# Two ways to run ingestion:
#  - REDIS_URL set   -> Celery worker (docker compose locally)
#  - REDIS_URL unset -> background thread inside the API (free single-service hosting)
REDIS_URL = os.getenv("REDIS_URL", "").strip()
USE_CELERY = bool(REDIS_URL)

if USE_CELERY:
    from celery import Celery

    celery_app = Celery("documind", broker=REDIS_URL)
    celery_app.conf.update(
        broker_connection_retry_on_startup=True,
        # One task at a time keeps a single copy of the embedding model in RAM
        worker_concurrency=int(os.getenv("CELERY_CONCURRENCY", "1")),
        worker_prefetch_multiplier=1,
    )

_model = None
_model_lock = threading.Lock()
_executor = None if USE_CELERY else ThreadPoolExecutor(max_workers=1)


def open_pdf(doc):
    """Open a document's PDF from Postgres (falls back to the old on-disk path)."""
    if doc.pdf_data:
        return fitz.open(stream=doc.pdf_data, filetype="pdf")
    if os.path.isfile(doc.filepath):
        return fitz.open(doc.filepath)
    raise FileNotFoundError("PDF data missing, please re-upload this file")


def _get_model():
    # fastembed runs the same bge-small model through ONNX Runtime: no torch,
    # a few hundred MB less RAM, which is what lets this fit on a 512 MB free server.
    global _model
    if _model is None:
        with _model_lock:
            if _model is None:
                from fastembed import TextEmbedding

                _model = TextEmbedding(EMBED_MODEL, cache_dir=MODEL_CACHE, threads=1)
    return _model


def embed(texts):
    if not texts:
        return []
    vectors = np.array(list(_get_model().embed(texts, batch_size=16)), dtype=np.float32)
    norms = np.linalg.norm(vectors, axis=1, keepdims=True)
    norms[norms == 0] = 1
    return (vectors / norms).tolist()


def split_text(text, max_chars=1100, overlap=180):
    text = " ".join(text.split())
    if not text:
        return []
    out = []
    pos = 0
    while pos < len(text):
        end = min(pos + max_chars, len(text))
        if end < len(text):
            boundary = text.rfind(" ", pos + max_chars // 2, end)
            if boundary > pos:
                end = boundary
        out.append(text[pos:end])
        if end == len(text):
            break
        pos = max(pos + 1, end - overlap)
    return out


def ingest_pdf(doc_id):
    with Session() as db:
        doc = db.get(Document, doc_id)
        if not doc:
            return

        doc.status = "processing"
        doc.error = None
        db.commit()

        try:
            with open_pdf(doc) as pdf:
                page_count = len(pdf)
                items = [
                    (page_index + 1, chunk)
                    for page_index, page in enumerate(pdf)
                    for chunk in split_text(page.get_text())
                ]

            if not items:
                raise ValueError("No extractable text; scanned PDFs require OCR")

            # Generate vectors in batches to avoid a large one-shot inference.
            vectors = []
            for start in range(0, len(items), 32):
                vectors.extend(
                    embed([content for _, content in items[start:start + 32]])
                )

            # Re-running ingestion replaces old chunks instead of duplicating them.
            db.execute(delete(Chunk).where(Chunk.document_id == doc.id))
            for (page_number, content), vector in zip(items, vectors):
                db.add(
                    Chunk(
                        document_id=doc.id,
                        page_number=page_number,
                        content=content,
                        embedding=vector,
                    )
                )

            doc.page_count = page_count
            doc.status = "ready"
            db.commit()

        except Exception as exc:
            db.rollback()
            doc = db.get(Document, doc_id)
            if doc:
                doc.status = "failed"
                doc.error = str(exc)[:1000]
                db.commit()


if USE_CELERY:
    ingest_task = celery_app.task(name="ingest_pdf")(ingest_pdf)


def _run_safely(doc_id):
    try:
        ingest_pdf(doc_id)
    except Exception:
        logger.exception("Ingestion crashed for document %s", doc_id)


def enqueue_ingest(doc_id):
    if USE_CELERY:
        ingest_task.delay(doc_id)
    else:
        _executor.submit(_run_safely, doc_id)


def resume_unfinished():
    """Free hosts restart containers without warning. Pick up anything that was
    mid-ingestion so it doesn't sit on 'processing' forever."""
    if USE_CELERY:
        return
    with Session() as db:
        ids = db.scalars(
            select(Document.id).where(Document.status.in_(["queued", "processing"]))
        ).all()
    for doc_id in ids:
        enqueue_ingest(doc_id)
    if ids:
        logger.info("Re-queued %d unfinished documents", len(ids))
