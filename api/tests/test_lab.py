"""What If Lab: batter v bowler."""

import random

import pytest
from fastapi.testclient import TestClient

from gully_api import lab
from gully_api.main import app
from gully_api.sim.rates import RUNS
from test_players import _db_loaded

KOHLI, BUMRAH = "ba607b88", "462411b3"


@pytest.fixture(scope="module")
def client():
    if not _db_loaded():        # where REQUIRE_DB is set, test_players fails instead
        pytest.skip("Postgres not running or not loaded")
    with TestClient(app) as c:
        yield c


def ask(client, status=200, **params):
    r = client.get("/api/v1/lab/duel", params={"batter": KOHLI, "bowler": BUMRAH, "format": "IPL", **params})
    assert r.status_code == status, r.text
    return r.json()


def test_figures_by_hand():
    # Two balls, each: out 1/4, dot 1/4, four 1/2.
    f = lab.figures([[0.25, 0.25, 0, 0, 0, 0.5, 0]] * 2)
    assert f.balls == 1.8                       # 1 + 3/4
    assert f.out_pct == pytest.approx(43.8, abs=0.05)
    assert f.runs == 3.5                        # 2 off each ball faced
    assert (f.runs_low, f.runs_high) == (0, 4)


def test_figures_match_playing_it_out(client):
    d = ask(client, balls=24, phase="death")
    odds, rng = d["odds"], random.Random(1)
    n, runs, out = 20000, 0, 0
    for _ in range(n):
        p = odds[0]["p"]
        for ball in range(24):
            p = next((o["p"] for o in odds if o["ball"] == ball), p)
            i = rng.choices(range(7), p)[0]
            if i == 0:
                out += 1
                break
            runs += RUNS[i]
    assert runs / n == pytest.approx(d["figures"]["runs"], abs=0.5)
    assert 100 * out / n == pytest.approx(d["figures"]["out_pct"], abs=1.2)


@pytest.mark.parametrize("fmt", ["Test", "ODI", "T20I", "IPL"])
def test_every_format_answers_sensibly(client, fmt):
    d = ask(client, format=fmt, balls=60)
    assert [s["phase"] for s in d["stages"]] == ["PP", "middle", "death"]
    for f in (d["figures"], d["average"], *(s["figures"] for s in d["stages"])):
        assert 0 < f["out_pct"] < 100 and 0 < f["balls"] <= 60 and f["runs_low"] <= f["runs_high"]
        assert 20 < f["strike_rate"] < 260
    assert d["odds"][0]["ball"] == 0 and all(sum(o["p"]) == pytest.approx(1, abs=1e-3) for o in d["odds"])
    assert sum(d["wicket_kinds"].values()) == pytest.approx(1, abs=1e-3)
    assert "run out" not in d["wicket_kinds"]


def test_the_scenario_moves_the_odds_the_right_way(client):
    def f(**kw):
        return ask(client, **kw)["figures"]
    base = f()
    assert f(intent="safe")["out_pct"] < base["out_pct"] < f(intent="attack")["out_pct"]
    assert f(intent="safe")["strike_rate"] < base["strike_rate"] < f(intent="attack")["strike_rate"]
    assert f(ground="big")["runs"] < base["runs"] < f(ground="small")["runs"]
    for later in ("in", "set"):       # real batters level off after about 15 balls, so no order between these
        assert base["strike_rate"] < f(batter_state=later)["strike_rate"]
    assert base["out_pct"] < f(balls=60)["out_pct"]


def test_roles_can_be_turned_round(client):
    d = ask(client, batter=BUMRAH, bowler=KOHLI)
    assert d["batter"]["id"] == BUMRAH


def test_the_same_question_is_answered_from_memory(client):
    params = {"batter": KOHLI, "bowler": BUMRAH, "format": "IPL", "balls": 18}
    first = client.get("/api/v1/lab/duel", params=params)
    again = client.get("/api/v1/lab/duel", params=params)
    assert again.headers.get("x-cache") == "hit" and again.json() == first.json()


def test_what_it_turns_away(client):
    ask(client, 422, bowler=KOHLI)
    ask(client, 404, bowler="nobody")
    ask(client, 422, format="WPL")
    ask(client, 422, balls=600)
    women = client.get("/api/v1/players", params={"gender": "female", "limit": 1}).json()["items"][0]["id"]
    assert "can't meet" in ask(client, 422, bowler=women)["detail"]


def test_womens_t20i_duel(client):
    mandhana, schutt = "5d2eda89", "17608a6f"
    d = ask(client, batter=mandhana, bowler=schutt, format="W-T20I", phase="PP")
    assert not d["batter"]["thin"] and not d["bowler"]["thin"]
    assert 2 < d["figures"]["runs"] < 25 and 0 < d["figures"]["out_pct"] < 60
    men = ask(client, format="T20I", phase="PP")
    assert d["average"]["runs"] < men["average"]["runs"]        # rates of their own
    ask(client, 422, format="W-T20I")                           # Kohli v Bumrah


@pytest.mark.parametrize("fmt", ["Test", "ODI", "T20I", "IPL"])
def test_the_average_pair_scores_at_the_formats_real_rate(client, fmt):
    # Over by over the getting-set curve moves it, so allow some room either way.
    real = lab._fit()[fmt]["average"]["middle"]
    said = ask(client, format=fmt, batter_state="in", balls=6)["average"]
    assert said["strike_rate"] == pytest.approx(100 * sum(p * r for p, r in zip(real, RUNS)), rel=0.12)
