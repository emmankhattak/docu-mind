import os
from urllib.parse import quote

from sqlalchemy import (
    JSON,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    LargeBinary,
    String,
    Text,
    create_engine,
    func,
    text,
)
from sqlalchemy.orm import DeclarativeBase, deferred, sessionmaker
from pgvector.sqlalchemy import Vector


def _database_url():
    url = os.getenv("DATABASE_URL", "").strip()

    # Fallback: some Postgres templates on Railway expose PGHOST/PGUSER/... but
    # the reference to DATABASE_URL may be missing on a service.
    if not url and os.getenv("PGHOST"):
        url = "postgresql://{user}:{pw}@{host}:{port}/{db}".format(
            user=quote(os.getenv("PGUSER", "postgres"), safe=""),
            pw=quote(os.getenv("PGPASSWORD", ""), safe=""),
            host=os.environ["PGHOST"],
            port=os.getenv("PGPORT", "5432"),
            db=os.getenv("PGDATABASE", "railway"),
        )

    if not url:
        if os.getenv("RAILWAY_ENVIRONMENT"):
            seen = sorted(k for k in os.environ if "DATABASE" in k or k.startswith("PG"))
            raise RuntimeError(
                "DATABASE_URL is empty on Railway service "
                f"'{os.getenv('RAILWAY_SERVICE_NAME', '?')}'. "
                "Add it in this service's Variables tab as a reference to the "
                "pgvector database (Add Reference -> <db service> -> DATABASE_URL) "
                "and press Deploy on the staged changes. "
                f"DB-related variables this container can see: {seen or 'none'}"
            )
        # Local dev without docker compose
        url = "postgresql://documind:documind@localhost:5432/documind"

    # Railway hands out postgres:// or postgresql:// URLs. SQLAlchemy would pick
    # psycopg2 for those, but we install psycopg 3.
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            url = "postgresql+psycopg://" + url[len(prefix):]
            break
    return url


# pool_recycle: serverless Postgres (Neon) drops idle connections when it scales to zero
engine = create_engine(_database_url(), pool_pre_ping=True, pool_recycle=240, pool_size=3, max_overflow=2)
Session = sessionmaker(bind=engine)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True)
    email = Column(String(255), unique=True, nullable=False)
    password_hash = Column(String(255), nullable=False)


class Document(Base):
    __tablename__ = "documents"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    filename = Column(String(255), nullable=False)
    filepath = Column(Text, nullable=False)
    # PDF bytes live in Postgres so the API and the worker (separate containers
    # on Railway) both see the same file, and redeploys don't wipe uploads.
    pdf_data = deferred(Column(LargeBinary, nullable=True))
    status = Column(String(30), default="queued")
    page_count = Column(Integer, default=0)
    error = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class Chunk(Base):
    __tablename__ = "chunks"
    id = Column(Integer, primary_key=True)
    document_id = Column(Integer, ForeignKey("documents.id", ondelete="CASCADE"), nullable=False)
    page_number = Column(Integer, nullable=False)
    content = Column(Text, nullable=False)
    embedding = Column(Vector(384), nullable=False)


class Conversation(Base):
    __tablename__ = "conversations"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    title = Column(String(255), default="Research conversation")
    # Nullable: conversations created before these columns existed keep NULL
    # (the sidebar lists them under "Older") instead of all looking brand new.
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    # Bumped whenever a question is asked, so the sidebar can sort by activity.
    updated_at = Column(DateTime(timezone=True), server_default=func.now())


class Message(Base):
    __tablename__ = "messages"
    id = Column(Integer, primary_key=True)
    conversation_id = Column(Integer, ForeignKey("conversations.id"), nullable=False)
    role = Column(String(20), nullable=False)
    content = Column(Text, nullable=False)
    citations = Column(JSON, default=list)


def init_db():
    with engine.begin() as conn:
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
    Base.metadata.create_all(engine)
    # create_all doesn't add columns to tables that already exist
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE documents ADD COLUMN IF NOT EXISTS pdf_data BYTEA"))
        # Conversation timestamps. Added without a default first so existing rows
        # stay NULL (unknown age), then the default applies to new rows only.
        for column in ("created_at", "updated_at"):
            conn.execute(text(f"ALTER TABLE conversations ADD COLUMN IF NOT EXISTS {column} TIMESTAMPTZ"))
            conn.execute(text(f"ALTER TABLE conversations ALTER COLUMN {column} SET DEFAULT now()"))
