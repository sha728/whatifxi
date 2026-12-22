"""Popular comparisons: the pairs the sitemap and the site's links put forward.
Need Postgres up and `gully-pipeline load` run; skipped otherwise."""

import re

import pytest
from fastapi.testclient import TestClient

from gully_api.main import app
from test_players import _db_loaded

pytestmark = pytest.mark.skipif(not _db_loaded(), reason="Postgres not running or not loaded")

KOHLI, SMITH = "ba607b88", "30a45b23"


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_sitemap_lists_each_popular_pair_once(client):
    pairs = client.get("/api/v1/sitemap").json()["comparisons"]
    keys = [frozenset((p["a"]["id"], p["b"]["id"])) for p in pairs]
    assert 500 < len(keys) < 2000
    assert len(keys) == len(set(keys)) and all(len(k) == 2 for k in keys)
    assert frozenset((KOHLI, SMITH)) in keys
    # The web address of a pair ends in the two ids, which it reads back as 8 hex digits.
    assert all(re.fullmatch(r"[0-9a-f]{8}", i) for k in keys for i in k)


def test_popular_for_one_player(client):
    rows = client.get("/api/v1/compare/popular", params={"player": KOHLI, "limit": 12}).json()
    assert len(rows) == 12
    assert all(KOHLI in (r["a"]["id"], r["b"]["id"]) for r in rows)
    assert client.get("/api/v1/compare/popular", params={"player": "nobody"}).json() == []


def test_popular_for_womens_cricket(client):
    rows = client.get("/api/v1/compare/popular", params={"gender": "female"}).json()
    assert len(rows) == 24 and all(r["gender"] == "female" for r in rows)
