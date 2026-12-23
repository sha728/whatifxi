import logging
import select
import time
from collections.abc import AsyncIterator, Generator
from pathlib import Path

import anyio
import psycopg
from fastapi.concurrency import contextmanager_in_threadpool
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .settings import settings

# Created on app startup and closed on shutdown. A closed psycopg pool cannot be
# reopened, so each startup (e.g. each test client) gets a fresh one.
_pool: ConnectionPool | None = None
MAX_CONNECTIONS = 10
CHECK_SECONDS = 2      # how long a pooled connection has to answer before it's called dead
CONNECT_SECONDS = 5    # and how long a new one has to open before trying again
QUERY_SECONDS = 20     # and how long the database can send nothing during a query
_turns: anyio.Semaphore | None = None   # one per connection: see get_conn


def _configure(conn) -> None:
    # Default word-similarity threshold (0.6) misses one-letter-swap typos such as
    # "bumrha" -> "JJ Bumrah" (0.57); 0.4 keeps those while dropping most noise.
    conn.execute("SET pg_trgm.word_similarity_threshold = 0.4")
    conn.commit()


def _until_silent(gen: Generator) -> Generator:
    """Run psycopg's wait for an answer, but give up after QUERY_SECONDS without a byte.
    psycopg wakes it every 0.1 s, sending 0 when nothing has come."""
    heard = time.monotonic()
    try:
        state = next(gen)
        while True:
            ready = yield state
            now = time.monotonic()
            if ready:
                heard = now
            elif now - heard > QUERY_SECONDS:
                raise psycopg.OperationalError(f"no answer from the database for {QUERY_SECONDS} s")
            state = gen.send(ready)
    except StopIteration as done:
        return done.value


class Connection(psycopg.Connection):
    """One whose queries can't wait for ever on a link that went silent."""

    def wait(self, gen, *args, **kwargs):
        limited = _until_silent(gen)
        try:
            return super().wait(limited, *args, **kwargs)
        except psycopg.OperationalError as e:
            if str(e).startswith("no answer from the database"):
                self.close()        # the pool replaces it; its answer may still turn up
            raise


def _check(conn) -> None:
    """Raise if the connection is dead, within CHECK_SECONDS. psycopg_pool's own check has
    no limit: on a link that went silent it waits as long as the network lets it, and the
    visitor with it (seen live on 2026-12-23: 30 s, then an error)."""
    try:
        pg = conn.pgconn
        pg.send_query(b"")
        deadline = time.monotonic() + CHECK_SECONDS
        while True:
            pg.consume_input()
            if not pg.is_busy():
                if pg.get_result() is None:
                    return
                continue
            if not select.select([pg.socket], [], [], max(0, deadline - time.monotonic()))[0]:
                raise psycopg.OperationalError(f"database connection silent for {CHECK_SECONDS} s")
    except psycopg.Error as e:
        logging.getLogger(__name__).warning("replacing the database connections: %s", e)
        conn.close()
        # The others are as old, so likely as dead: replace them now, not one wait each.
        if _pool is not None:
            _pool.drain()
        raise


def open_pool() -> None:
    """A hosted database (Aiven, Neon before it) can drop idle connections, or
    restart under us. So: test each connection before lending it out (a dead
    one is replaced, not handed to a request), retire idle ones before the server
    would drop them, and keep the TCP link alive in between. Nothing waits on a silent
    link for long: see ``_check`` and ``Connection``."""
    global _pool, _turns
    _turns = anyio.Semaphore(MAX_CONNECTIONS)
    _pool = ConnectionPool(
        settings.database_url,
        connection_class=Connection,
        open=True,
        min_size=1,
        max_size=MAX_CONNECTIONS,
        configure=_configure,
        check=_check,
        max_idle=240,
        kwargs={"row_factory": dict_row, "keepalives": 1, "keepalives_idle": 30,
                "keepalives_interval": 10, "keepalives_count": 3,
                "connect_timeout": CONNECT_SECONDS},
    )


def check_pool() -> None:
    """Replace the connections now (after a request hit a broken one). Not the pool's
    check(), which tests them one by one with no time limit."""
    if _pool is not None:
        _pool.drain()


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
