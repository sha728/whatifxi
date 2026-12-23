"""Auction rooms over the API and WebSocket (need the loaded database)."""

import pytest
from fastapi.testclient import TestClient

from gully_api.main import app
from gully_api.auction.pool import TOP_PRICE
from test_players import _db_loaded

pytestmark = pytest.mark.skipif(not _db_loaded(), reason="Postgres not running or not loaded")
A = "/api/v1"


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def until(ws, pred, limit=400):
    """Read messages until one matches."""
    for _ in range(limit):
        m = ws.receive_json()
        if pred(m):
            return m
    raise AssertionError("never saw the expected message")


def test_pool_is_priced_and_sorted(client):
    from gully_api import db
    from gully_api.auction.pool import build_pool
    with db._pool.connection() as conn:
        pool = build_pool(conn, "mega", 10)
    assert len(pool) == 10 * 25 + 20
    assert pool[0]["fair"] == TOP_PRICE and all(p["base"] <= p["fair"] for p in pool)
    assert sum(p["overseas"] for p in pool) > 50
    rashid = next((p for p in pool if p["short_name"] == "Rashid Khan" and p["country"] == "Afghanistan"), None)
    assert rashid and rashid["overseas"] and rashid["capped"]          # filled in by hand


def test_room_flow(client):
    r = client.post(f"{A}/rooms", json={"nickname": "Host", "teams": 2, "humans": 2, "speed": "fast"})
    assert r.status_code == 200, r.text
    host = r.json()
    code = host["code"]
    guest = client.post(f"{A}/rooms/{code.lower()}/join", json={"nickname": "Guest"}).json()
    assert guest["franchise"] != host["franchise"]
    assert client.post(f"{A}/rooms/{code}/join", json={"nickname": "Late"}).status_code == 409
    assert client.post(f"{A}/rooms/NOPE00/join", json={"nickname": "x"}).status_code == 404

    with client.websocket_connect(f"{A}/ws/rooms/{code}?token={guest['token']}") as gws:
        first = gws.receive_json()
        assert first["phase"] == "lobby" and first["you"] == guest["franchise"] and not first["host"]
        gws.send_json({"type": "start"})
        assert "host" in until(gws, lambda m: m["type"] == "error")["message"]

        with client.websocket_connect(f"{A}/ws/rooms/{code}?token={host['token']}") as hws:
            assert hws.receive_json()["host"]
            hws.send_json({"type": "start"})
            live = until(hws, lambda m: m["type"] == "state" and m["phase"] == "live")
            lot = live["lot"]
            hws.send_json({"type": "bid", "amount": lot["next"]})
            led = until(hws, lambda m: m["type"] == "state" and m["lot"] and m["lot"]["leader"] == host["franchise"])
            assert led["lot"]["price"] == lot["next"]
            hws.send_json({"type": "bid", "amount": led["lot"]["next"]})
            assert "already" in until(hws, lambda m: m["type"] == "error")["message"]
            # Guest passes; the lot closes on the clock and the host owns the player.
            gws.send_json({"type": "pass"})
            sold = until(hws, lambda m: m["type"] == "state" and m["log"] and m["log"][-1]["player"] == lot["player"]["id"])
            mine = next(f for f in sold["franchises"] if f["id"] == host["franchise"])
            assert mine["squad"][0]["id"] == lot["player"]["id"]

    state = client.get(f"{A}/rooms/{code}").json()
    assert state["live"] and state["code"] == code and "token" not in str(state)


def test_watchers_cannot_bid(client):
    host = client.post(f"{A}/rooms", json={"nickname": "Solo", "teams": 2, "humans": 1}).json()
    with client.websocket_connect(f"{A}/ws/rooms/{host['code']}") as ws:
        assert ws.receive_json()["you"] is None
        ws.send_json({"type": "pass"})
        assert "watching" in until(ws, lambda m: m["type"] == "error")["message"]


def test_bot_auction_on_the_real_pool_looks_like_a_market(client):
    """Not every star at the same price, and nobody sits on half their purse."""
    import statistics
    from gully_api import db
    from gully_api.auction.pool import RULES, build_pool
    from gully_api.auction.room import Room
    with db._pool.connection() as conn:
        pool = build_pool(conn, "mega", 10)
    r = Room("TESTAA", "mega", RULES["mega"], pool, teams=10, humans=1, seed=11)
    r.start(0, r.host_token)
    me = r.by_token(r.host_token)
    t = 0.0
    while r.phase == "live":
        if r.lot and me.id not in r.lot.passed:
            r.pass_(me.id)
        t += 0.5
        r.tick(t)
    sold = {e["player"]: e["price"] for e in r.log if e["result"] == "sold"}
    marquee = [sold[p["id"]] for p in pool[:12] if p["id"] in sold]
    assert max(marquee) - min(marquee) >= 500                # a ₹5 cr+ spread, not one going rate
    assert statistics.median(marquee) <= 1.25 * TOP_PRICE
    spent = [RULES["mega"]["purse_lakh"] - f.purse for f in r.franchises.values() if f.bot]
    assert min(spent) >= 0.6 * RULES["mega"]["purse_lakh"]


def test_mini_room_replays_the_2026_auction(client):
    from gully_api import db
    from gully_api.auction.mini import build_mini
    with db._pool.connection() as conn:
        m = build_mini(conn)
    assert len(m["lots"]) == 77 and m["lots"][0][0] == "BA1" and m["lots"][-1][0] == "ACC"
    assert sum(len(s) for s in m["squads"].values()) == 173
    assert m["purse"]["MI"] == 275 and m["purse"]["KKR"] > 6000       # MI had ₹2.75 cr left
    everyone = [e for _, e in m["lots"]] + list(m["players"].values())
    assert not any((e["last_ipl"] or "") >= "2025/26" for e in everyone)   # nothing from after the auction
    # A last team always comes with its season, even for someone out of the IPL for years.
    assert all(bool(e["last_team"]) == bool(e["last_ipl"]) for e in everyone)
    sarfaraz = next(e for e in everyone if e["id"] == "f088b960")
    assert (sarfaraz["last_team"], sarfaraz["last_ipl"]) == ("Delhi Capitals", "2023")
    green = next(e for _, e in m["lots"] if e["name"] == "Cameron Green")
    assert green["overseas"] and m["real"][green["id"]] == {"team": "KKR", "price": 2520}
    r = client.post(f"{A}/rooms", json={"nickname": "Me", "mode": "mini", "teams": 3, "humans": 1})
    assert r.status_code == 200, r.text
    state = client.get(f"{A}/rooms/{r.json()['code']}").json()
    assert len(state["franchises"]) == 10 and state["mode_name"] == "IPL 2026 auction" and state["year"] == 2026
    assert "2520" not in str(state)                                    # no spoilers


def test_the_2027_auction_is_an_option(client):
    from gully_api import db
    from gully_api.auction.mini import build_mini, build_squads, rules_for
    with db._pool.connection() as conn:
        m, squads = build_mini(conn, 2027), build_squads(conn, 2027)
    assert len(m["lots"]) == len(m["real"]) == 68 and m["lots"][-1][0] == "ACC"
    assert sum(len(s) for s in m["squads"].values()) == 181
    everyone = [e for _, e in m["lots"]] + list(m["players"].values())
    assert not any((e["last_ipl"] or "") >= "2026/27" for e in everyone)
    # The three sales Wikipedia's tables had wrong or left out.
    real = {e["name"]: m["real"][e["id"]] for _, e in m["lots"]}
    assert real["Siddharth Joon"] == {"team": "LSG", "price": 1975}
    assert real["Nahid Rana"] == {"team": "RR", "price": 1500}
    assert real["Yash Rathod"] == {"team": "GT", "price": 30}
    assert sum(r["price"] for r in real.values()) == 22325            # the IPL's own total: 223.25 cr
    rules = rules_for("squads", 2027)
    assert rules["purse_lakh"] == 13000
    for fid, squad in squads["squads"].items():
        assert rules["squad_min"] <= len(squad) <= rules["squad_max"], fid
        assert sum(squads["players"][s["id"]]["overseas"] for s in squad) <= rules["overseas_max"], fid
        assert squads["purse"][fid] >= 0, fid

    for mode, name in (("mini", "IPL 2027 auction"), ("squads", "IPL 2027 squads")):
        r = client.post(f"{A}/rooms", json={"nickname": "Me", "mode": mode, "year": 2027})
        assert r.status_code == 200, r.text
        state = client.get(f"{A}/rooms/{r.json()['code']}").json()
        assert state["mode_name"] == name and state["year"] == 2027
    assert client.post(f"{A}/rooms", json={"nickname": "Me", "mode": "mini", "year": 2025}).status_code == 422


def test_taking_a_team_in_the_replay_takes_its_real_squad(client):
    """Taking RCB gives you RCB's retained players and purse, not your old team's."""
    from gully_api import db
    from gully_api.auction.mini import build_mini, rules_for
    from gully_api.auction.room import Room
    with db._pool.connection() as conn:
        m = build_mini(conn)
    r = Room("SWAPAA", "mini", rules_for("mini"), [], 10, 1, seed=3, replay=m)
    start = r.by_token(r.host_token)
    target = "RCB" if start.id != "RCB" else "CSK"
    you = r.choose(start, target)
    assert you.id == target and r.by_token(r.host_token) is you
    assert [s["id"] for s in you.squad] == [s["id"] for s in m["squads"][target]]
    assert you.purse == m["purse"][target]
    assert [s["id"] for s in r.franchises[start.id].squad] == [s["id"] for s in m["squads"][start.id]]


def test_squads_room_skips_the_auction(client):
    """Squads mode: the real 2026 squads, friends pick teams, start goes straight to the season."""
    import time
    from gully_api import db
    from gully_api.auction.mini import build_squads, rules_for
    with db._pool.connection() as conn:
        m = build_squads(conn)
    assert m["lots"] == [] and sum(len(s) for s in m["squads"].values()) == 173 + 77
    rules = rules_for("squads")
    for fid, squad in m["squads"].items():
        assert rules["squad_min"] <= len(squad) <= rules["squad_max"], fid
        assert sum(m["players"][s["id"]]["overseas"] for s in squad) <= rules["overseas_max"], fid
    green = next(p for p in m["players"].values() if p["name"] == "Cameron Green")
    assert green["id"] in {s["id"] for s in m["squads"]["KKR"]}

    host = client.post(f"{A}/rooms", json={"nickname": "Host", "mode": "squads", "humans": 2}).json()
    code = host["code"]
    state = client.get(f"{A}/rooms/{code}").json()
    assert state["mode_name"] == "IPL 2026 squads" and state["total"] == 0
    assert all(f["size"] >= rules["squad_min"] for f in state["franchises"])
    want = "RCB" if host["franchise"] != "RCB" else "CSK"
    guest = client.post(f"{A}/rooms/{code}/join", json={"nickname": "Guest", "franchise": want}).json()
    assert guest["franchise"] == want

    with client.websocket_connect(f"{A}/ws/rooms/{code}?token={host['token']}") as ws:
        assert ws.receive_json()["host"]
        ws.send_json({"type": "start"})
        ended = until(ws, lambda msg: msg["type"] == "state" and msg["phase"] == "ended")
    rcb = next(f for f in ended["result"]["franchises"] if f["id"] == want)
    assert rcb["owner"] == "Guest" and len(rcb["squad"]) == len(m["squads"][want])
    assert client.post(f"{A}/rooms/{code}/join", json={"nickname": "Late"}).status_code == 409

    # The season picks up from there, like after any auction.
    for _ in range(40):
        s = client.get(f"{A}/rooms/{code}/season", params={"token": guest["token"]})
        if s.status_code == 200:
            break
        time.sleep(0.25)
    assert s.status_code == 200, s.text
    try:
        assert client.post(f"{A}/rooms/{code}/season/start", json={"token": host["token"]}).status_code == 200
    finally:
        with db._pool.connection() as conn:
            conn.execute("DELETE FROM seasons WHERE code = %s", (code,))
            conn.execute("DELETE FROM auction_rooms WHERE code = %s", (code,))
