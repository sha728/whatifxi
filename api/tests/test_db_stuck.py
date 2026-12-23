"""A database link that goes silent: still open, but nothing comes back (a network
between hosts can drop one without telling either end). It must not hold a visitor up."""
import socket
import threading
import time

import psycopg
import pytest
from psycopg.conninfo import conninfo_to_dict, make_conninfo

from gully_api import db
from gully_api.settings import settings


class Relay:
    """Passes traffic to Postgres until ``freeze()``: from then on the links already open
    swallow everything. New ones work, unless ``refuse_new``: they connect and hear nothing."""

    def __init__(self, host: str, port: int):
        self.target, self.frozen, self.links, self.refuse_new = (host, port), set(), [], False
        self.server = socket.create_server(("127.0.0.1", 0))
        self.port = self.server.getsockname()[1]
        threading.Thread(target=self._accept, daemon=True).start()

    def _accept(self):
        while True:
            try:
                client, _ = self.server.accept()
            except OSError:
                return
            n = len(self.links)
            self.links.append(client)
            if self.refuse_new:
                continue
            upstream = socket.create_connection(self.target)
            for a, b in ((client, upstream), (upstream, client)):
                threading.Thread(target=self._pump, args=(n, a, b), daemon=True).start()

    def _pump(self, n, a, b):
        try:
            while data := a.recv(65536):
                if n not in self.frozen:
                    b.sendall(data)
        except OSError:
            pass
        if n not in self.frozen:
            b.close()

    def freeze(self):
        self.frozen = set(range(len(self.links)))

    def close(self):
        self.server.close()
        for s in self.links:
            s.close()


@pytest.fixture
def relay(monkeypatch):
    info = conninfo_to_dict(settings.database_url)
    try:
        psycopg.connect(settings.database_url, connect_timeout=2).close()
    except psycopg.OperationalError:
        pytest.skip("Postgres not running")
    r = Relay(info.get("host", "localhost"), int(info.get("port", 5432)))
    monkeypatch.setattr(settings, "database_url", make_conninfo(settings.database_url, host="127.0.0.1", port=r.port))
    monkeypatch.setattr(db, "_pool", None)
    monkeypatch.setattr(db, "_turns", None)
    db.open_pool()
    yield r
    db.close_pool()
    r.close()


def _ask() -> float:
    t = time.monotonic()
    with db.connection() as conn:
        assert conn.execute("SELECT 1 AS one").fetchone()["one"] == 1
    return time.monotonic() - t


def test_a_silent_connection_is_replaced_quickly(relay):
    _ask()
    relay.freeze()
    assert _ask() < 8          # was the pool's whole 30 s, then an error
    assert _ask() < 1          # and the replacement stays


def test_connecting_gives_up_and_tries_again(relay):
    _ask()
    relay.freeze()
    relay.refuse_new = True    # the database is out of reach for a few seconds
    threading.Timer(4, lambda: setattr(relay, "refuse_new", False)).start()
    assert _ask() < 16


def test_a_query_under_way_gives_up(relay, monkeypatch):
    monkeypatch.setattr(db, "QUERY_SECONDS", 2)
    _ask()
    threading.Timer(0.5, relay.freeze).start()
    t = time.monotonic()
    with pytest.raises(psycopg.OperationalError, match="no answer"), db.connection() as conn:
        conn.execute("SELECT pg_sleep(1)")
    assert time.monotonic() - t < 5
    assert _ask() < 4          # the pool may hold another silent one: 2 s to find out


def test_a_slow_answer_within_the_limit_is_fine(relay, monkeypatch):
    monkeypatch.setattr(db, "QUERY_SECONDS", 2)
    with db.connection() as conn:
        assert conn.execute("SELECT pg_sleep(1), 7 AS n").fetchone()["n"] == 7
