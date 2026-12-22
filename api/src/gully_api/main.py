from contextlib import asynccontextmanager

import logging

import psycopg
from fastapi import APIRouter, FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware

from . import compare, h2h, memory, meta, players, popular, sitemap, splits, venues
from .xi import router as xi_router
from .auction import router as auction_router
from .season import router as season_router
from .auction.live import ROOMS, Store
from .db import apply_app_schema, check_pool, close_pool, connection, open_pool
from .settings import settings


@asynccontextmanager
async def lifespan(app: FastAPI):
    open_pool()
    memory.forget()                        # a fresh start may be on fresh data
    apply_app_schema()
    ROOMS.store = Store(connection)        # running auctions survive a restart
    try:
        await run_in_threadpool(ROOMS.store.prune)
    except Exception as e:  # pragma: no cover - startup without a database
        logging.getLogger(__name__).warning("old auction snapshots not pruned: %s", e)
    try:
        yield
    finally:
        await ROOMS.save_all()             # a deploy or sleep: keep where every room was
        close_pool()


app = FastAPI(title="What If XI API", version="0.1.0", lifespan=lifespan)
# Innermost (added first), so a remembered answer still gets its caller's CORS headers.
app.add_middleware(memory.Answers)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_origin_regex=settings.cors_origin_regex,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.middleware("http")
async def retry_on_lost_database(request: Request, call_next):
    """A read that fails because the database connection dropped (the hosted
    database waking from sleep) is tried once more on a fresh connection. Writes
    aren't retried: they might have half-happened."""
    try:
        return await call_next(request)
    except psycopg.OperationalError as e:
        if request.method not in ("GET", "HEAD"):
            raise
        logging.getLogger(__name__).warning("database connection lost, retrying %s: %s", request.url.path, e)
        await run_in_threadpool(check_pool)
        return await call_next(request)


v1 = APIRouter(prefix="/api/v1")


@v1.get("/health")
def health() -> dict:
    return {"status": "ok"}


v1.include_router(players.router)
v1.include_router(compare.router)
v1.include_router(popular.router)
v1.include_router(h2h.router)
v1.include_router(splits.router)
v1.include_router(venues.router)
v1.include_router(sitemap.router)
v1.include_router(meta.router)
v1.include_router(xi_router.router)
v1.include_router(auction_router.router)
v1.include_router(season_router.router)
app.include_router(v1)
