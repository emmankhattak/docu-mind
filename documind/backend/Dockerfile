FROM python:3.11-slim
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Bake the embedding model (ONNX, ~130 MB) into the image so a cold start
# doesn't have to download it again
ENV MODEL_CACHE=/app/.models
RUN python -c "from fastembed import TextEmbedding; TextEmbedding('BAAI/bge-small-en-v1.5', cache_dir='/app/.models')"

COPY app ./app

# Fewer glibc memory pools: stops a multi-threaded server from slowly growing
# its memory, which matters on a 512 MB free instance.
ENV MALLOC_ARENA_MAX=2

# Render/Railway/Koyeb all set $PORT. Locally it falls back to 8000.
# Without REDIS_URL, PDFs are processed in a background thread inside this process.
# With REDIS_URL (docker compose), run a separate worker:
#   celery -A app.tasks.celery_app worker --loglevel=info --concurrency=1
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
