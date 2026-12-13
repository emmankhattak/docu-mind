"""Usage limits that keep a public deployment inside its free quotas.

Each limit can be changed with an environment variable of the same name, and
0 turns it off. The defaults suit the free hosting this project targets: a
512 MB API server, a 1 GB Postgres database and Groq's free tier.
"""
import os
import threading
import time
from collections import defaultdict, deque


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, default))
    except ValueError:
        return default


MAX_UPLOAD_MB = _int("MAX_UPLOAD_MB", 25)
# Processing runs at roughly 12 minutes per 100 pages on a 0.1-CPU free server,
# and the browser tab must stay open meanwhile, so keep PDFs fairly short.
MAX_PDF_PAGES = _int("MAX_PDF_PAGES", 100)
MAX_DOCUMENTS_PER_USER = _int("MAX_DOCUMENTS_PER_USER", 20)
MAX_STORAGE_MB_PER_USER = _int("MAX_STORAGE_MB_PER_USER", 50)
# Uploads stop when the whole database reaches this size, before the free
# plan's hard limit makes every write fail.
MAX_DATABASE_MB = _int("MAX_DATABASE_MB", 800)
MAX_QUESTIONS_PER_DAY = _int("MAX_QUESTIONS_PER_DAY", 25)
LOGIN_FAILURES_PER_15_MIN = _int("LOGIN_FAILURES_PER_15_MIN", 5)
SIGNUPS_PER_IP_PER_HOUR = _int("SIGNUPS_PER_IP_PER_HOUR", 5)


class Throttle:
    """Counts events per key over a sliding time window.

    Kept in memory: it resets when the server restarts, which is fine for a
    single server and needs no extra service such as Redis.
    """

    def __init__(self, limit: int, window_seconds: int):
        self.limit = limit
        self.window = window_seconds
        self._events: dict[str, deque] = defaultdict(deque)
        self._lock = threading.Lock()

    def _prune(self, key: str, now: float) -> deque:
        events = self._events[key]
        while events and events[0] <= now - self.window:
            events.popleft()
        if not events:
            del self._events[key]
            return deque()
        return events

    def retry_after(self, key: str) -> int:
        """Seconds until `key` may try again; 0 if it may try now."""
        if not self.limit:
            return 0
        now = time.time()
        with self._lock:
            events = self._prune(key, now)
            if len(events) < self.limit:
                return 0
            return max(1, int(events[0] + self.window - now) + 1)

    def hit(self, key: str) -> None:
        if not self.limit:
            return
        with self._lock:
            self._events[key].append(time.time())

    def reset(self, key: str) -> None:
        with self._lock:
            self._events.pop(key, None)


def minutes(seconds: int) -> str:
    m = max(1, round(seconds / 60))
    return f"{m} minute{'s' if m != 1 else ''}"
