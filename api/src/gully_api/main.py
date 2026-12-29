from contextlib import asynccontextmanager

import logging

import psycopg
from fastapi import APIRouter, FastAPI
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from . import compare, h2h, lab, lab_teams, memory, meta, players, popular, sitemap, splits, venues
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

class RetryOnLostDatabase:
    """A read that fails because the database connection dropped is tried once more on
    fresh connections. Writes aren't retried: they might have half-happened. Plain ASGI,
    because an @app.middleware("http") function can't run the same request twice."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] not in ("GET", "HEAD"):
            return await self.app(scope, receive, send)
        started = False

        async def sending(message):
            nonlocal started
            started = True
            await send(message)

        try:
            return await self.app(dict(scope), receive, sending)   # a copy: routing writes to it
        except psycopg.OperationalError as e:
            if started:
                raise
            logging.getLogger(__name__).warning("database connection lost, retrying %s: %s", scope["path"], e)
        await run_in_threadpool(check_pool)
        await self.app(scope, receive, send)


app.add_middleware(RetryOnLostDatabase)
# Outermost, so remembered answers are compressed too. Render's free plan includes 5 GB
# of outbound traffic a month, and the site's server fetching player pages for crawlers
# was using most of it: JSON shrinks to a fraction of its size. Small answers are sent
# as they are; WebSockets (auction rooms) pass through untouched.
app.add_middleware(GZipMiddleware, minimum_size=1024)


v1 = APIRouter(prefix="/api/v1")


@v1.get("/health")
def health() -> dict:
    return {"status": "ok"}


v1.include_router(players.router)
v1.include_router(compare.router)
v1.include_router(popular.router)
v1.include_router(h2h.router)
v1.include_router(lab.router)
v1.include_router(lab_teams.router)
v1.include_router(splits.router)
v1.include_router(venues.router)
v1.include_router(sitemap.router)
v1.include_router(meta.router)
v1.include_router(xi_router.router)
v1.include_router(auction_router.router)
v1.include_router(season_router.router)
app.include_router(v1)
