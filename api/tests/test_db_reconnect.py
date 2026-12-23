"""The API survives its database connections being dropped (as the hosted
database does when it suspends after a few idle minutes)."""

import psycopg
import pytest
from fastapi.testclient import TestClient

from gully_api.main import app
from gully_api.settings import settings
from test_players import _db_loaded

pytestmark = pytest.mark.skipif(not _db_loaded(), reason="Postgres not running or not loaded")


def drop_api_connections() -> int:
    """Close every other connection to the database, like a server going to sleep."""
    with psycopg.connect(settings.database_url, autocommit=True) as c:
        return c.execute(
            "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity "
            "WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend'"
        ).fetchone()[0]


def test_requests_after_the_connections_were_dropped_still_work():
    with TestClient(app) as client:
        assert client.get("/api/v1/players", params={"limit": 1}).status_code == 200
        assert drop_api_connections() >= 1
        for path in ("/api/v1/players?limit=1", "/api/v1/players/ba607b88", "/api/v1/players?q=kohli"):
            assert client.get(path).status_code == 200, path


def test_a_read_that_loses_its_connection_part_way_is_run_again(monkeypatch):
    from gully_api import players
    real, calls = players.mu.for_player, []

    def lost_once(conn, *args):
        calls.append(1)
        if len(calls) == 1:
            drop_api_connections()      # so the next query on this connection fails
        return real(conn, *args)

    monkeypatch.setattr(players.mu, "for_player", lost_once)
    with TestClient(app) as client:
        r = client.get("/api/v1/players/ba607b88", params={"format": "ODI"}, headers={"origin": settings.cors_origins[0]})
    assert r.status_code == 200 and r.json()["player"]["name"] == "V Kohli"
    assert len(calls) == 2
    assert r.headers.get("access-control-allow-origin")      # the retried answer still reaches the site
