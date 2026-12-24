"""Integration tests for /compare, /venues and the richer profile.
Need Postgres up and `gully-pipeline load` run; skipped otherwise."""

import pytest
from fastapi.testclient import TestClient

from gully_api.main import app
from test_players import _db_loaded

pytestmark = pytest.mark.skipif(not _db_loaded(), reason="Postgres not running or not loaded")


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def pid(client, q, fmt=None):
    params = {"q": q, **({"format": fmt} if fmt else {})}
    return client.get("/api/v1/players", params=params).json()["items"][0]["id"]


def test_compare_career_and_year_range(client):
    kohli, smith = pid(client, "kohli"), pid(client, "steve smith", "Test")
    r = client.get("/api/v1/compare", params={"a": kohli, "b": smith, "format": "Test"})
    assert r.status_code == 200
    k, s = r.json()["players"]
    assert k["name"] == "V Kohli" and k["totals"]["runs"] == 9230
    metrics = {m["key"]: m for m in k["metrics"]}
    assert metrics["bat_avg"]["value"] == pytest.approx(46.85, abs=0.01)
    assert 80 < metrics["bat_avg"]["percentile"] <= 100      # elite among 500+ ball batters
    assert metrics["bowl_econ"]["higher_is_better"] is False
    ranged = client.get("/api/v1/compare", params={"a": kohli, "b": smith, "format": "Test",
                                                   "from_year": 2016, "to_year": 2019}).json()
    assert 0 < ranged["players"][0]["totals"]["runs"] < 9230


def test_compare_bowler_percentiles_and_errors(client):
    bumrah, kohli = pid(client, "bumrah"), pid(client, "kohli")
    r = client.get("/api/v1/compare", params={"a": bumrah, "b": kohli, "format": "IPL"}).json()
    b = {m["key"]: m for m in r["players"][0]["metrics"]}
    assert b["bowl_econ"]["percentile"] > 80   # among the most economical (early-era bowlers rank higher)
    assert client.get("/api/v1/compare", params={"a": "nope", "b": kohli, "format": "IPL"}).status_code == 404
    assert client.get("/api/v1/compare", params={"a": bumrah, "b": kohli, "format": "IPL",
                                                 "from_year": 2020, "to_year": 2010}).status_code == 422


def test_venues(client):
    hits = client.get("/api/v1/venues", params={"q": "chinnaswamy"}).json()
    assert hits[0]["id"] == "m-chinnaswamy-stadium"
    page = client.get("/api/v1/venues/m-chinnaswamy-stadium").json()
    fmts = {f["format"]: f for f in page["formats"]}
    assert fmts["IPL"]["matches"] > 90 and 150 < fmts["IPL"]["avg_first_innings"] < 220
    assert page["top_batters"][0]["name"] == "V Kohli"       # leaders default to most-played format
    delhi = client.get("/api/v1/venues/arun-jaitley-stadium").json()
    assert {f["format"]: f for f in delhi["formats"]}["IPL"]["matches"] > 100   # Kotla merged in
    assert client.get("/api/v1/venues/nowhere").status_code == 404


def test_profile_has_dismissals_and_venues(client):
    kohli = pid(client, "kohli")
    p = client.get(f"/api/v1/players/{kohli}", params={"format": "IPL"}).json()
    assert p["dismissals"][0]["kind"] == "caught"
    assert p["venues"][0]["venue_name"] == "M Chinnaswamy Stadium"
    assert all(v["format"] == "IPL" for v in p["venues"])
    assert "exp_sixes" not in p["phases"][0]      # simulator-only columns stay out of the API


def test_small_samples_are_not_ranked(client):
    """Kohli's 29 Test overs must not rank against specialist bowlers."""
    kohli, smith = pid(client, "kohli"), pid(client, "steve smith", "Test")
    k = client.get("/api/v1/compare", params={"a": kohli, "b": smith, "format": "Test"}).json()["players"][0]
    m = {x["key"]: x for x in k["metrics"]}
    assert m["bowl_econ"]["qualified"] is False and m["bowl_econ"]["percentile"] is None
    assert m["bowl_econ"]["value"] is not None            # still shown, just not ranked
    assert m["bat_avg"]["qualified"] is True and m["bat_avg"]["percentile"] is not None


def test_venue_search_is_strict(client):
    names = [v["name"] for v in client.get("/api/v1/venues", params={"q": "rashid"}).json()]
    assert not any("Shahid" in n for n in names)          # no loose fuzzy noise
    assert client.get("/api/v1/venues", params={"q": "wankhede"}).json()[0]["id"] == "wankhede-stadium"
    assert client.get("/api/v1/venues", params={"q": "chinaswamy"}).json()[0]["id"] == "m-chinnaswamy-stadium"


def test_batter_v_bowler_both_ways(client):
    kohli, starc = pid(client, "kohli"), pid(client, "mitchell starc", "Test")
    r = client.get("/api/v1/h2h", params={"a": kohli, "b": starc, "format": "ODI"})
    assert r.status_code == 200
    h = r.json()
    m = h["a_bats"]                                   # Kohli batting against Starc
    assert m and m["batter_id"] == kohli and m["bowler_id"] == starc
    assert m["balls"] >= 6 and m["runs"] >= 0 and m["matches"] >= 1
    assert m["strike_rate"] == round(100 * m["runs"] / m["balls"], 1)
    assert h["b_bats"] is None or h["b_bats"]["batter_id"] == starc
    # Every T20I or IPL meeting is also in all T20 cricket.
    t20i = client.get("/api/v1/h2h", params={"a": kohli, "b": starc, "format": "T20I"}).json()["a_bats"]
    t20 = client.get("/api/v1/h2h", params={"a": kohli, "b": starc, "format": "T20"}).json()["a_bats"]
    if t20i:
        assert t20 and t20["balls"] >= t20i["balls"]
    assert client.get("/api/v1/h2h", params={"a": "nobody", "b": starc, "format": "ODI"}).status_code == 404


def test_rivals_lists(client):
    kohli = pid(client, "kohli")
    r = client.get(f"/api/v1/players/{kohli}/rivals", params={"format": "IPL"}).json()
    assert r["nemeses"] and all(m["batter_id"] == kohli and m["outs"] > 0 and m["balls"] >= 24 for m in r["nemeses"])
    outs = [m["outs"] for m in r["nemeses"]]
    assert outs == sorted(outs, reverse=True)
    runs = [m["runs"] for m in r["feasted_on"]]
    assert runs == sorted(runs, reverse=True)
    bumrah = pid(client, "bumrah")
    b = client.get(f"/api/v1/players/{bumrah}/rivals", params={"format": "IPL"}).json()
    assert b["bunnies"] and all(m["bowler_id"] == bumrah for m in b["bunnies"])


def test_player_splits_add_up_to_career(client):
    kohli = pid(client, "kohli")
    s = client.get(f"/api/v1/players/{kohli}/splits", params={"format": "IPL"}).json()
    career = client.get(f"/api/v1/players/{kohli}").json()
    ipl = next(f for f in career["formats"] if f["format"] == "IPL")
    # Setting v chasing and batting position each cover every innings he batted.
    assert [r["value"] for r in s["innings"]] == ["set", "chase"]
    for kind in ("innings", "position"):
        assert sum(r["runs"] for r in s[kind]) == ipl["runs"]
        assert sum(r["bat_innings"] for r in s[kind]) == ipl["bat_innings"]
    assert [int(r["value"]) for r in s["position"]] == sorted(int(r["value"]) for r in s["position"])
    assert {r["value"] for r in s["result"]} <= {"won", "lost"}
    opp = [r["balls_faced"] + r["balls_bowled"] for r in s["opposition"]]
    assert opp == sorted(opp, reverse=True) and len(opp) > 5


def test_test_splits_are_by_innings(client):
    root = pid(client, "joe root", "Test")
    s = client.get(f"/api/v1/players/{root}/splits", params={"format": "Test"}).json()
    assert [r["value"] for r in s["innings"]] == ["1", "2", "3", "4"]
    assert "drawn" in {r["value"] for r in s["result"]}


def test_player_ranks(client):
    bumrah = pid(client, "bumrah")
    r = client.get(f"/api/v1/players/{bumrah}/ranks", params={"format": "IPL"}).json()
    econ = next(m for m in r["metrics"] if m["key"] == "bowl_econ")
    assert econ["qualified"] and econ["percentile"] > 80
    assert r["pool_bowling"] > 50 and r["pool_batting"] > 50
    # He hasn't faced enough balls to be ranked as a batter.
    assert not next(m for m in r["metrics"] if m["key"] == "bat_avg")["qualified"]
    assert client.get(f"/api/v1/players/{bumrah}/splits", params={"format": "IPL"}).json()["position"]


def test_game_state_metrics(client):
    kohli = pid(client, "virat kohli", "IPL")
    ranks = client.get(f"/api/v1/players/{kohli}/ranks", params={"format": "IPL"}).json()
    by = {m["key"]: m for m in ranks["metrics"]}
    # A long, good IPL career: positive wins added, ranked, in the top half.
    assert by["wins_added_bat"]["value"] > 0 and by["wins_added_bat"]["percentile"] > 50
    assert by["impact_bat"]["qualified"]
    assert by["impact_bowl"]["label"] == "Impact per 4 overs"
    odi = client.get(f"/api/v1/players/{kohli}/ranks", params={"format": "ODI"}).json()
    assert {m["key"]: m for m in odi["metrics"]}["impact_bowl"]["label"] == "Impact per 10 overs"
    # The model doesn't cover Tests.
    test = client.get(f"/api/v1/players/{kohli}/ranks", params={"format": "Test"}).json()
    assert not {m["key"] for m in test["metrics"]} & {"wins_added_bat", "impact_bat"}
    # Bumrah: elite bowler on both.
    bumrah = pid(client, "jasprit bumrah", "IPL")
    b = {m["key"]: m for m in client.get(f"/api/v1/players/{bumrah}/ranks", params={"format": "IPL"}).json()["metrics"]}
    assert b["wins_added_bowl"]["percentile"] > 90 and b["impact_bowl"]["percentile"] > 90


def test_sitemap_lists_established_players_and_grounds(client):
    r = client.get("/api/v1/sitemap")
    assert r.status_code == 200
    body = r.json()
    ids = {p["id"] for p in body["players"]}
    assert "ba607b88" in ids                      # Kohli
    assert len(body["players"]) > 1000
    assert len(body["venues"]) > 100
    assert "wankhede-stadium" in body["venues"]


def test_main_format_on_rivals_splits_ranks_and_list_rows(client):
    """`main` resolves to the format the profile opens on, so a page can ask for all
    four at once; lists say each player's main format, so links can skip ?format."""
    kohli = pid(client, "kohli")
    seasons = client.get(f"/api/v1/players/{kohli}", params={"format": "main"}).json()["seasons"]
    main = seasons[0]["format"]
    for part in ("rivals", "splits", "ranks"):
        got = client.get(f"/api/v1/players/{kohli}/{part}", params={"format": "main"})
        assert got.status_code == 200 and got.json()["format"] == main
        want = client.get(f"/api/v1/players/{kohli}/{part}", params={"format": got.json()["format"]}).json()
        assert got.json() == want
    assert client.get("/api/v1/players/nobody/ranks", params={"format": "main"}).status_code == 404
    row = client.get("/api/v1/players", params={"q": "kohli"}).json()["items"][0]
    assert row["main_format"] == main
    page = client.get("/api/v1/venues/m-chinnaswamy-stadium").json()
    assert page["top_batters"] and all(r["main_format"] for r in page["top_batters"] + page["top_bowlers"])
