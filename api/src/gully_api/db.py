import logging
from collections.abc import AsyncIterator
from pathlib import Path

import anyio
from fastapi.concurrency import contextmanager_in_threadpool
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .settings import settings

# Created on app startup and closed on shutdown. A closed psycopg pool cannot be
# reopened, so each startup (e.g. each test client) gets a fresh one.
_pool: ConnectionPool | None = None
MAX_CONNECTIONS = 10
_turns: anyio.Semaphore | None = None   # one per connection: see get_conn


def _configure(conn) -> None:
    # Default word-similarity threshold (0.6) misses one-letter-swap typos such as
    # "bumrha" -> "JJ Bumrah" (0.57); 0.4 keeps those while dropping most noise.
    conn.execute("SET pg_trgm.word_similarity_threshold = 0.4")
    conn.commit()


def open_pool() -> None:
    """A hosted database (Aiven, Neon before it) can drop idle connections, or
    restart under us. So: test each connection before lending it out (a dead
    one is replaced, not handed to a request), retire idle ones before the server
    would drop them, and keep the TCP link alive in between."""
    global _pool, _turns
    _turns = anyio.Semaphore(MAX_CONNECTIONS)
    _pool = ConnectionPool(
        settings.database_url,
        open=True,
        min_size=1,
        max_size=MAX_CONNECTIONS,
        configure=_configure,
        check=ConnectionPool.check_connection,
        max_idle=240,
        kwargs={"row_factory": dict_row, "keepalives": 1, "keepalives_idle": 30,
                "keepalives_interval": 10, "keepalives_count": 3},
    )


def check_pool() -> None:
    """Drop any broken connections now (after a request hit one)."""
    if _pool is not None:
        _pool.check()


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


async def get_conn() -> AsyncIterator:
    """FastAPI dependency: borrow a pooled connection for one request.

    Requests queue for a turn here, before taking a worker thread. Waiting inside the
    pool would hold a thread each; a burst of requests then took every thread, and the
    requests that had a connection couldn't get one to finish and give it back, so the
    whole API froze until the pool's 30 s timeout."""
    if _pool is None or _turns is None:
        raise RuntimeError("database pool not open (app startup did not run)")
    async with _turns, contextmanager_in_threadpool(_pool.connection()) as conn:
        yield conn


APP_SCHEMA = Path(__file__).resolve().parents[2] / "db" / "schema" / "app.sql"


def apply_app_schema() -> None:
    """Create the API's own tables (xi_challenges, sim_results) if missing. Safe to
    run on every start; a database that isn't up yet is logged, not fatal."""
    if _pool is None:
        return
    try:
        with _pool.connection(timeout=5) as conn:
            conn.execute(APP_SCHEMA.read_text())
    except Exception as e:  # pragma: no cover - startup without a database
        logging.getLogger(__name__).warning("app schema not applied: %s", e)


def connection():
    """A pooled connection outside a request (background tasks)."""
    if _pool is None:
        raise RuntimeError("database pool not open (app startup did not run)")
    return _pool.connection()
