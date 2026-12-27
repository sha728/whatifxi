"""What the API keeps in memory so the database isn't asked the same thing twice.

The player data only changes when the pipeline's tables are loaded again (about weekly),
but every page view used to work everything out afresh, which crawlers alone turned into
more than the hosted database's CPU could take. So:
  - Answers remembers whole responses of the read-only data endpoints;
  - other modules (compare.py's ranking pools, popular.py's pairs) keep what they derive.
All of it is dropped when data_coverage says new data was loaded, looked at every few
minutes, and on every start."""

import logging
import re
import threading
import time
from collections import OrderedDict
from collections.abc import Callable

from fastapi.concurrency import run_in_threadpool
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from . import db

CHECK_SECONDS = 300             # how often to look for newly loaded data
KEEP_SECONDS = 24 * 3600        # and a limit anyway, for changes that carry no stamp (portraits)
MAX_BYTES = 64 * 1024 * 1024    # Render's free plan has 512 MB for the whole API

# Only answers made purely from the player data: never games, drafts, auctions or reports.
_PLAYER = r"/players/[^/]+(/(splits|ranks|rivals))?"
_DATA = re.compile(rf"^/api/v1({_PLAYER}|/players|/compare|/compare/popular|/h2h|/lab/duel|/lab/teams(/sides|/series)?|/venues(/[^/]+)?|/sitemap|/meta/coverage)$")

_clearers: list[Callable[[], None]] = []
_lock = threading.Lock()
_stamp: object = None           # when the data now remembered was loaded
_checked: float | None = None   # when we last looked
generation = 0                  # goes up each time everything is dropped


def on_new_data(clear: Callable[[], None]) -> Callable[[], None]:
    """Register a function that forgets something derived from the player data."""
    _clearers.append(clear)
    return clear


def forget() -> None:
    global generation, _checked, _stamp
    with _lock:
        generation += 1
        _checked = _stamp = None
        for clear in _clearers:
            clear()


def _loaded_at() -> object:
    with db.connection() as conn:
        if not conn.execute("SELECT to_regclass('data_coverage') IS NOT NULL AS ok").fetchone()["ok"]:
            return "never"
        return conn.execute("SELECT max(loaded_at) AS at FROM data_coverage").fetchone()["at"]


def check_for_new_data() -> None:
    """Forget everything if the data was loaded again. If the database can't be asked,
    carry on with what we have and try again next time."""
    global _checked, _stamp
    _checked = time.monotonic()         # first, so other requests don't all look too
    try:
        stamp = _loaded_at()
    except Exception as e:
        logging.getLogger(__name__).warning("couldn't check for new data: %s", e)
        return
    if _stamp is not None and stamp != _stamp:
        forget()
    _stamp, _checked = stamp, time.monotonic()


class Answers:
    """ASGI middleware: successful GETs of the data endpoints, by path and query. The
    ones not asked for longest go first when it is full. Searches as people type are
    left out: there are too many different ones to be worth the room."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app
        self.kept: OrderedDict[tuple[str, bytes], tuple[float, list, bytes]] = OrderedDict()
        self.bytes = 0
        self.lock = threading.Lock()    # clearing happens on a worker thread
        on_new_data(self.clear)

    def clear(self) -> None:
        with self.lock:
            self.kept.clear()
            self.bytes = 0

    def _drop(self, key: tuple[str, bytes]) -> None:
        old = self.kept.pop(key, None)
        if old:
            self.bytes -= len(old[2])

    def _keep(self, key: tuple[str, bytes], headers: list, body: bytes) -> None:
        with self.lock:
            self._drop(key)
            self.kept[key] = (time.monotonic(), headers, body)
            self.bytes += len(body)
            while self.bytes > MAX_BYTES:
                self._drop(next(iter(self.kept)))

    def _find(self, key: tuple[str, bytes]) -> tuple[float, list, bytes] | None:
        with self.lock:
            hit = self.kept.get(key)
            if hit is None or time.monotonic() - hit[0] >= KEEP_SECONDS:
                return None
            self.kept.move_to_end(key)
            return hit

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        query = scope.get("query_string", b"")
        if (scope["type"] != "http" or scope["method"] != "GET" or not _DATA.match(scope["path"])
                or re.search(rb"(^|&)q=", query)):
            await self.app(scope, receive, send)
            return
        if _checked is None or time.monotonic() - _checked > CHECK_SECONDS:
            await run_in_threadpool(check_for_new_data)

        key = (scope["path"], query)
        if hit := self._find(key):
            await send({"type": "http.response.start", "status": 200, "headers": [*hit[1], (b"x-cache", b"hit")]})
            await send({"type": "http.response.body", "body": hit[2]})
            return

        began, status, headers, parts = generation, 0, [], []

        async def record(message: Message) -> None:
            nonlocal status, headers
            if message["type"] == "http.response.start":
                status, headers = message["status"], list(message.get("headers", []))
            elif message["type"] == "http.response.body" and status == 200:
                parts.append(message.get("body", b""))
                # An answer worked out from data that has since been replaced isn't kept.
                if not message.get("more_body") and began == generation:
                    self._keep(key, headers, b"".join(parts))
            await send(message)

        await self.app(scope, receive, record)
