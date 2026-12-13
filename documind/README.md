# DocuMind
### AI-Powered Research Assistant | Full-Stack RAG Application

**DocuMind** is a full-stack AI research assistant that transforms PDF documents into an interactive, evidence-backed knowledge base.

Built using **Next.js, FastAPI, PostgreSQL with pgvector, Celery, Redis, fastembed, and Groq**, DocuMind allows users to upload research papers, ask natural-language questions, compare multiple documents, and receive AI-generated answers with clickable source citations.

Unlike a general-purpose chatbot, DocuMind uses **Retrieval-Augmented Generation (RAG)** to ground its responses in the user's uploaded documents.

**Developed by Emman Khattak**

[LinkedIn](https://www.linkedin.com/in/emman-khattak) | [GitHub](https://github.com/emmankhattak) | [Portfolio](https://portfolio-ten-blond-72.vercel.app)

---

## Key Features

- **PDF Upload & Processing** — Upload PDFs up to 25 MB and 100 pages. Text is extracted page by page, split into passages, embedded, and indexed in the background, with live status updates (queued → processing → ready). Documents can be deleted after a confirmation.
- **AI-Powered Question Answering** — Ask questions in natural language and get answers drawn only from the selected documents. A strict system prompt tells the model not to invent findings, statistics, or citations.
- **Multi-Document Research** — Select up to 20 documents and compare findings, methodologies, and limitations across them. Retrieval reserves passages from each selected document so one paper can't crowd out the others.
- **Semantic Search** — Questions and passages are compared as vector embeddings using cosine similarity in pgvector.
- **Clickable Source Citations** — Each `[n]` marker in an answer opens the original PDF at the cited page. Every answer lists the documents and pages it drew on, with the pages it cites highlighted, and each source passage can be read on its own.
- **Document Shortcuts** — One-click Summarize, Explain simply, Key points, Study notes, Quiz me, Flashcards, and Dates, names & stats. They use the same retrieval and model as questions, with excerpts spread across the whole document.
- **Real-Time Response Streaming** — Answers appear as they are generated, using Server-Sent Events (SSE).
- **Formatted Answers** — Answers render as Markdown, including tables and lists, with HTML sanitization.
- **Authentication** — Email and password accounts with Argon2 password hashing and JWT sessions. Each user sees only their own documents and conversations.
- **Conversation Management** — Every question and answer is saved. Search chats by title, browse them grouped into Today, Previous 7 days and Older, and rename or permanently delete them (after a confirmation) from a three-dot menu.
- **Research Report Exports** — Export a whole conversation or a single answer, with its sources, as Markdown or as a formatted PDF through the browser's print dialog. Single answers can also be saved as a Word-compatible `.doc` file.
- **Ambient Background** — Subtle animated waves with a Start / Pause control. The choice is remembered, and the waves start paused for people who prefer reduced motion.
- **Background PDF Processing** — Ingestion runs on a Celery worker with Redis, or on a background thread inside the API when Redis isn't configured.
- **Fair-Use Limits** — Per-user limits on documents, storage, and daily questions, a size cap for the whole database, and throttled logins and sign-ups keep a public demo inside free-tier quotas. Every limit can be changed with an environment variable.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| Frontend | Next.js 15, React 19, TypeScript, react-markdown |
| Backend | Python, FastAPI, SQLAlchemy |
| Database | PostgreSQL, pgvector |
| PDF Parsing | PyMuPDF |
| Embeddings | fastembed (ONNX Runtime), BAAI/bge-small-en-v1.5 |
| AI Inference | Groq API, GPT-OSS 20B |
| Background Jobs | Celery, Redis (optional) |
| Authentication | JWT, Argon2 password hashing |
| Communication | REST API, Server-Sent Events |
| Containerization | Docker, Docker Compose |
| Hosting | Vercel, Render, Neon |

---

## How DocuMind Works

DocuMind implements a Retrieval-Augmented Generation pipeline:

1. **Document ingestion:** Users upload PDFs through the web interface. The API validates each file and stores it in PostgreSQL.
2. **Text extraction:** PyMuPDF extracts the text of each page, keeping page numbers.
3. **Chunking:** Each page is split into passages of about 1,100 characters with 180 characters of overlap, broken at word boundaries.
4. **Embedding generation:** fastembed runs the BAAI/bge-small-en-v1.5 model to turn each passage into a 384-dimension vector.
5. **Vector storage:** Vectors, passage text, and page numbers are stored in PostgreSQL with pgvector.
6. **Semantic retrieval:** A user's question is embedded and compared against indexed passages using cosine similarity.
7. **Multi-document retrieval:** Each selected document gets a share of the 12 context slots, and any remaining slots go to the best passages overall.
8. **Grounded generation:** The retrieved passages are sent to GPT-OSS 20B on Groq, with instructions to answer only from them and to cite each claim.
9. **Streaming and citations:** The sources are sent first, then the answer streams token by token. Both are saved to the conversation.

### System Architecture

```text
                   +---------------------+
                   |    Next.js Client   |
                   |  Upload / Chat UI   |
                   +----------+----------+
                              |  REST + SSE
                              v
                   +---------------------+
                   |     FastAPI API     |
                   |   Auth / Querying   |
                   +----------+----------+
                              |
              +---------------+----------------+
              |                                |
              v                                v
    +------------------+             +------------------+
    |  Celery + Redis  |             |    PostgreSQL    |
    |  (or in-process  |             |    + pgvector    |
    |  thread)         |             +------------------+
    +---------+--------+                       ^
              |                                |
              v                                |
    +------------------+                       |
    | PDF extraction   |-----------------------+
    | Chunking +       |
    | Embeddings       |
    +------------------+

    Query -> Embed -> pgvector retrieval -> Groq LLM
          -> SSE streaming -> Cited answer
```

---

## Engineering Challenges & Solutions

### 1. Balanced Retrieval Across Multiple Documents

**Challenge:** A global top-k similarity search could return passages predominantly from one document, even when users selected multiple research papers.

**Solution:** Implemented per-document retrieval quotas, followed by a global retrieval pass to fill remaining context slots.

**Result:** Improved representation of selected documents during comparative research queries.

### 2. Real-Time AI Response Streaming

**Challenge:** Delivering progressively generated answers while maintaining conversation state and source references.

**Solution:** Implemented Server-Sent Events between FastAPI and Next.js, separating source metadata, response tokens, and completion events. After the stream ends, the frontend reloads the saved answer from the server, so a dropped connection doesn't lose the response.

### 3. Asynchronous Document Ingestion

**Challenge:** PDF extraction and embedding generation can be computationally expensive and should not block HTTP requests.

**Solution:** Used Celery workers with Redis to process documents in the background and track ingestion status. When `REDIS_URL` isn't set, ingestion runs on a background thread inside the API instead, and documents left unfinished by a restart are queued again on startup. A document interrupted twice (for example because it ran the server out of memory) is marked failed instead of being retried on every restart.

### 4. Traceable AI Responses

**Challenge:** AI-generated research answers need to be verifiable against their original sources.

**Solution:** Stored document IDs, chunk IDs, and page numbers alongside retrieved passages, enabling clickable source references in the frontend.

### 5. Running on a 512 MB Free Server

**Challenge:** PyTorch-based embedding libraries need more memory than a free hosting tier provides, and even with a lighter runtime a single large PDF could run the server out of memory.

**Solution:** Ran the same bge-small model through fastembed on ONNX Runtime with its memory arena turned off, embedded passages four at a time, and stored each batch as soon as it was ready, so a long PDF is never held in memory all at once. The model is built into the Docker image to shorten cold starts. In a container limited to 512 MB, a 10-page paper peaked at about 320 MB, and a 400-page, 20 MB PDF was processed completely at a peak of about 430 MB (before these changes it crashed the server within seconds). If a PDF still stops the server, it is retried once and then marked failed, so it can't keep restarting the server. PDFs are stored in PostgreSQL, so they survive redeploys and are visible to both the API and the worker.

---

## Getting Started

### Prerequisites

- Docker and Docker Compose
- A Groq API key

### Run with Docker Compose

**1. Clone the repository**

```bash
git clone https://github.com/emmankhattak/docu-mind.git
cd docu-mind/documind
```

**2. Configure environment variables**

```bash
cp .env.example .env
```

Open `.env` and set `GROQ_API_KEY` and a long random `JWT_SECRET`. Never commit real API keys, JWT secrets, or database credentials.

**3. Start the application**

```bash
docker compose up --build -d
```

This starts five services: PostgreSQL with pgvector, Redis, the API, a Celery worker, and the web app. The database tables and the pgvector extension are created automatically on first start.

**4. Open DocuMind**

Visit:

```text
http://localhost:3000
```

The API runs at `http://localhost:8000`, with interactive API docs at `http://localhost:8000/docs`.

Upload a PDF, wait until it shows **ready**, select it, and start asking research questions.

### Run without Docker

You need Python 3.11+, Node.js 20+, and a PostgreSQL database with the pgvector extension available.

**Backend**

```bash
cd backend
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env             # fill in DATABASE_URL, JWT_SECRET, GROQ_API_KEY
uvicorn app.main:app --reload --env-file .env
```

Without `REDIS_URL`, PDFs are processed in a background thread, so no Redis or worker is needed. The embedding model (about 130 MB) downloads to `backend/.models` on first use.

**Frontend**

```bash
cd frontend
npm install
npm run dev
```

The frontend calls `http://localhost:8000` by default. Set `NEXT_PUBLIC_API_URL` to point it at a different API.

### Environment Variables

| Variable | Used by | Purpose |
|---|---|---|
| `GROQ_API_KEY` | API | Required to generate answers |
| `JWT_SECRET` | API | Required. Signs login tokens and PDF links |
| `DATABASE_URL` | API, worker | PostgreSQL connection string. `postgres://` and `postgresql://` URLs both work |
| `REDIS_URL` | API, worker | Optional. When set, PDFs are processed by the Celery worker; when unset, by a thread inside the API |
| `CORS_ORIGINS` | API | Comma-separated frontend URLs allowed to call the API. Default: `http://localhost:3000` |
| `NEXT_PUBLIC_API_URL` | Frontend | API base URL. Built into the frontend at build time |
| `CELERY_CONCURRENCY` | Worker | Optional. Number of PDFs processed at once. Default: `1` |

Optional usage limits for the API (`0` turns a limit off):

| Variable | Default | Limit |
|---|---|---|
| `MAX_UPLOAD_MB` | `25` | Size of one PDF |
| `MAX_PDF_PAGES` | `100` | Pages in one PDF |
| `MAX_DOCUMENTS_PER_USER` | `20` | Documents each user can keep |
| `MAX_STORAGE_MB_PER_USER` | `50` | PDF storage per user |
| `MAX_DATABASE_MB` | `800` | Uploads pause when the whole database reaches this size |
| `MAX_QUESTIONS_PER_DAY` | `25` | Questions and shortcuts per user per day |
| `LOGIN_FAILURES_PER_15_MIN` | `5` | Wrong passwords before an email is locked for 15 minutes |
| `SIGNUPS_PER_IP_PER_HOUR` | `5` | New accounts per network per hour |

### Deployment

[DEPLOY.md](DEPLOY.md) describes a free deployment: frontend on Vercel, API on Render, and database on Neon. That setup runs without Redis and processes PDFs inside the API.

---

## API Reference

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/auth/signup` | Create an account and return a JWT |
| `POST` | `/auth/login` | Log in and return a JWT |
| `GET` | `/documents` | List your documents and their processing status |
| `POST` | `/documents/upload` | Upload a PDF |
| `DELETE` | `/documents/{id}` | Permanently delete a document and its search index |
| `GET` | `/documents/{id}/status` | Processing status of one document |
| `GET` | `/documents/{id}/pages/{page}` | Extracted text of one page |
| `GET` | `/documents/{id}/pdf` | The original PDF |
| `GET` | `/documents/{id}/pdf-link` | A 10-minute link for opening the PDF in the browser |
| `POST` | `/query` | Ask a question, or run a document shortcut by adding `action`. Streams sources, answer tokens, and completion over SSE |
| `GET` | `/conversations` | List your conversations, most recently active first |
| `GET` | `/conversations/{id}` | Messages and citations in one conversation |
| `PATCH` | `/conversations/{id}` | Rename a conversation |
| `DELETE` | `/conversations/{id}` | Permanently delete a conversation and its messages |
| `GET` | `/health` | Health check |

All endpoints except signup, login, and health require an `Authorization: Bearer <token>` header.

---

## Project Structure

```text
documind/
├── backend/
│   ├── app/
│   │   ├── main.py       # API routes: auth, documents, query streaming, conversations
│   │   ├── actions.py    # Instructions for the document shortcuts
│   │   ├── tasks.py      # PDF extraction, chunking, embeddings, background ingestion
│   │   ├── limits.py     # Usage limits and login/sign-up throttling
│   │   ├── db.py         # Database models and pgvector setup
│   │   └── auth.py       # Password hashing and JWT helpers
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── app/page.tsx      # The main UI: login, upload, chat, citations, exports
│   ├── components/       # Conversation list, shortcuts, sources, dialogs, waves, print view
│   ├── lib/              # Shared types, export and helper functions
│   └── Dockerfile
├── docker-compose.yml
└── DEPLOY.md
```

---

## Screenshots

Add screenshots showing:

1. DocuMind dashboard and developer branding
2. PDF upload and document selection
3. Multi-document comparison with formatted Markdown
4. Clickable citations and research export controls

---

## Future Improvements

- Conversation memory, so follow-up questions can build on earlier answers
- Deleting documents
- Hybrid keyword and semantic retrieval
- Reranking for higher-precision document search
- Automated citation-grounding evaluation
- Support for scanned PDFs through OCR
- Expanded document format support
- Native `.docx` and formatted PDF exports
- Object storage for uploaded files instead of PostgreSQL

---

## About the Developer

I'm **Emman Khattak**, the developer behind DocuMind.

I built this project to explore how modern full-stack development, semantic search, asynchronous processing, and large language models can work together to solve a practical research problem.

DocuMind reflects my interest in building AI applications that go beyond simple model integration, with an emphasis on backend architecture, data retrieval, usability, and verifiable outputs.

**Connect with me:**

- [LinkedIn](https://www.linkedin.com/in/emman-khattak)
- [GitHub](https://github.com/emmankhattak)
- [Portfolio](https://portfolio-ten-blond-72.vercel.app)
