"""Answers kept in memory: repeats skip the database, new data clears them, and only
the player data is ever kept. Need Postgres up and `gully-pipeline load` run."""

import pytest
from fastapi.testclient import TestClient

from gully_api import compare, memory
from gully_api.main import app
from test_players import _db_loaded

pytestmark = pytest.mark.skipif(not _db_loaded(), reason="Postgres not running or not loaded")

RANKS = "/api/v1/players/ba607b88/ranks?format=ODI"


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def test_a_repeat_is_answered_from_memory(client):
    first, again = client.get(RANKS), client.get(RANKS)
    assert "x-cache" not in first.headers and again.headers["x-cache"] == "hit"
    assert again.json() == first.json() and again.headers["content-type"] == first.headers["content-type"]
    # Another query is another answer.
    other = client.get(RANKS.replace("ODI", "Test"))
    assert "x-cache" not in other.headers and other.json()["format"] == "Test"


def test_each_caller_gets_its_own_cors_header(client):
    client.get(RANKS)
    for origin in ("http://localhost:3001", "http://localhost:3999"):
        r = client.get(RANKS, headers={"origin": origin})
        assert r.headers["x-cache"] == "hit" and r.headers["access-control-allow-origin"] == origin


@pytest.mark.parametrize("path", ["/api/v1/health", "/api/v1/players?q=kohli", "/api/v1/players/nobody"])
def test_not_kept(client, path):
    client.get(path)
    assert "x-cache" not in client.get(path).headers


def test_only_player_data_is_kept():
    paths = {p for p, methods in app.openapi()["paths"].items() if "get" in methods}
    kept = {p for p in paths if memory._DATA.match(p)}
    assert len(paths) > len(kept) > 5
    assert not [p for p in kept if any(w in p for w in ("/xi", "/auction", "/season", "/report", "/health"))]


def test_new_data_clears_everything(client, monkeypatch):
    client.get(RANKS)
    assert compare._pools
    monkeypatch.setattr(memory, "CHECK_SECONDS", -1)            # look on every request
    assert client.get(RANKS).headers.get("x-cache") == "hit"    # same data: still kept
    monkeypatch.setattr(memory, "_loaded_at", lambda: "a later load")
    assert "x-cache" not in client.get(RANKS).headers
    assert client.get(RANKS).headers.get("x-cache") == "hit"


def test_a_database_that_is_down_keeps_the_answers(client, monkeypatch):
    client.get(RANKS)
    monkeypatch.setattr(memory, "CHECK_SECONDS", -1)

    def down():
        raise OSError("no database")
    monkeypatch.setattr(memory, "_loaded_at", down)
    assert client.get(RANKS).headers.get("x-cache") == "hit"


def test_the_least_recently_used_answers_go_first(monkeypatch):
    monkeypatch.setattr(memory, "MAX_BYTES", 10)
    a = memory.Answers(app)
    memory._clearers.remove(a.clear)
    for n in "xyz":
        a._keep((n, b""), [], b"1234")
    assert [k[0] for k in a.kept] == ["y", "z"] and a.bytes == 8


def test_percentile():
    pool = [1.0, 2.0, 2.0, 4.0]
    assert compare._percentile(pool, 2.0, True) == 25.0     # beats only the 1
    assert compare._percentile(pool, 2.0, False) == 25.0    # lower is better: beats only the 4
    assert compare._percentile([], 1.0, True) is None
    assert compare._percentile([float(i) for i in range(16)], 1.0, True) == 6.3     # 6.25 rounds up
