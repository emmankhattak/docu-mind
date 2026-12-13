import logging
import os
import threading
from concurrent.futures import ThreadPoolExecutor

import fitz
import numpy as np
from sqlalchemy import delete, insert, select

from .db import Session, Document, Chunk

logger = logging.getLogger(__name__)

EMBED_MODEL = "BAAI/bge-small-en-v1.5"
# Texts per model call. Small batches keep the model's working memory low:
# measured peak ~270 MB with 4 vs ~370 MB with 16, at about the same speed.
EMBED_BATCH = 4
# Chunks embedded and written to the database per step, so a long PDF never
# holds all of its chunks and vectors in memory at once.
STORE_BATCH = 32
# Processing starts at most this many times per document (first run + one
# retry after a server restart).
MAX_ATTEMPTS = 2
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

                # No CPU memory arena: ONNX Runtime would otherwise keep its
                # largest working buffers allocated after every batch.
                _model = TextEmbedding(
                    EMBED_MODEL,
                    cache_dir=MODEL_CACHE,
                    threads=1,
                    enable_cpu_mem_arena=False,
                )
    return _model


def embed(texts):
    if not texts:
        return []
    vectors = np.array(list(_get_model().embed(texts, batch_size=EMBED_BATCH)), dtype=np.float32)
    norms = np.linalg.norm(vectors, axis=1, keepdims=True)
    norms[norms == 0] = 1
    return (vectors / norms).tolist()


def split_text(text, max_chars=1100, overlap=180):
    # Postgres text can't hold NUL characters, which some PDFs contain.
    text = " ".join(text.replace("\x00", " ").split())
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


def _store_chunks(db, doc_id, items):
    """Embed one batch of (page_number, text) pairs and insert them."""
    if not items:
        return 0
    vectors = embed([content for _, content in items])
    db.execute(
        insert(Chunk),
        [
            {"document_id": doc_id, "page_number": page_number, "content": content, "embedding": vector}
            for (page_number, content), vector in zip(items, vectors)
        ],
    )
    return len(items)


def ingest_pdf(doc_id):
    with Session() as db:
        doc = db.get(Document, doc_id)
        if not doc:
            return

        # Processing that was cut off twice (the server stopped mid-way both
        # times) most likely ran the server out of memory. Starting again would
        # crash it again on every restart, taking the app down for everyone.
        if (doc.attempts or 0) >= MAX_ATTEMPTS:
            doc.status = "failed"
            doc.error = (
                "Processing was interrupted twice, so it was stopped. This PDF may be "
                "too large for the server; try a smaller file or split it into parts."
            )
            db.commit()
            logger.warning("Document %s failed after %s interrupted attempts", doc_id, doc.attempts)
            return

        doc.attempts = (doc.attempts or 0) + 1
        doc.status = "processing"
        doc.error = None
        db.commit()

        try:
            # Re-running ingestion replaces old chunks instead of duplicating them.
            db.execute(delete(Chunk).where(Chunk.document_id == doc_id))
            db.commit()
            # Each batch is committed on its own: no transaction stays open for
            # the minutes a long PDF can take, so deleting the document
            # meanwhile waits for one batch at most. Questions only use
            # documents marked ready, so partial chunks are never searched.
            stored = 0
            with open_pdf(doc) as pdf:
                page_count = len(pdf)
                batch = []
                for page_index, page in enumerate(pdf):
                    for chunk in split_text(page.get_text()):
                        batch.append((page_index + 1, chunk))
                        if len(batch) == STORE_BATCH:
                            stored += _store_chunks(db, doc_id, batch)
                            db.commit()
                            batch = []
                stored += _store_chunks(db, doc_id, batch)

            if not stored:
                raise ValueError("No extractable text; scanned PDFs require OCR")

            doc.page_count = page_count
            doc.status = "ready"
            db.commit()

        except Exception as exc:
            db.rollback()
            doc = db.get(Document, doc_id)
            if doc:  # gone if it was deleted while processing
                db.execute(delete(Chunk).where(Chunk.document_id == doc_id))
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
