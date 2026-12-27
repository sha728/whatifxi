"""What If Lab: team v team."""

import pytest
from fastapi.testclient import TestClient

from gully_api import lab_teams
from gully_api.main import app
from test_players import _db_loaded


@pytest.fixture(scope="module")
def client():
    if not _db_loaded():        # where REQUIRE_DB is set, test_players fails instead
        pytest.skip("Postgres not running or not loaded")
    with TestClient(app) as c:
        yield c


def ask(client, path="/series", status=200, **params):
    r = client.get(f"/api/v1/lab/teams{path}", params={"format": "IPL", **params})
    assert r.status_code == status, r.text
    return r.json()


def squad(*roles, overseas=()):
    return [{"id": f"p{i:02}", "role": r, "keeps": r == "WK", "overseas": i in overseas, "rank": 100 - i}
            for i, r in enumerate(roles)]


def test_pick_keeps_room_for_a_keeper_and_bowlers():
    xi = lab_teams.pick(squad(*["BAT"] * 9, *["BOWL"] * 5, "WK"), False)
    roles = [p["role"] for p in xi]
    assert len(xi) == 11 and roles.count("WK") == 1 and roles.count("BOWL") == 5


def test_pick_caps_overseas():
    xi = lab_teams.pick(squad(*["AR"] * 10, "WK", *["AR"] * 4, overseas=range(7)), True)
    assert len(xi) == 11 and sum(p["overseas"] for p in xi) == 4


def test_a_winter_season_counts_mostly_for_its_second_year():
    assert lab_teams._years("ODI", "2010/11") == {2010: 0.35, 2011: 0.65}
    assert lab_teams._years("ODI", "2011") == {2011: 1.0}
    assert lab_teams._years("IPL", "2007/08") == {2008: 1.0}


def test_teams_to_choose_from(client):
    teams = {t["team"]: t for t in ask(client, "")["teams"]}
    assert "Delhi Daredevils" not in teams and 2008 in teams["Delhi Capitals"]["years"]
    assert teams["Mumbai Indians"]["best"] and not teams["Kochi Tuskers Kerala"]["best"]


@pytest.mark.parametrize("fmt,key,expected", [
    ("IPL", "Mumbai Indians:best", {"Rohit Sharma", "Jasprit Bumrah", "Lasith Malinga", "Kieron Pollard"}),
    ("Test", "England:2005", {"Andrew Flintoff", "Kevin Pietersen", "Steve Harmison"}),
    ("ODI", "Australia:2003", {"Ricky Ponting", "Adam Gilchrist", "Glenn McGrath"}),
    ("Test", "India:best", {"Sachin Tendulkar", "Virat Kohli", "Ravichandran Ashwin"}),
])
def test_sides_have_the_names_people_expect(client, fmt, key, expected):
    team, when = key.split(":")
    other = f"{team}:2012"
    side = ask(client, format=fmt, a=key, b=other)["sides"][0]
    assert side["name"] == (team if when == "best" else f"{team} {when}")
    assert len(side["xi"]) == 11 and expected <= {p["name"] for p in side["xi"]}
    assert side["keeper"] in {p["id"] for p in side["xi"]}


def test_series_is_the_same_every_time_and_its_matches_agree(client):
    q = {"a": "Mumbai Indians:2013", "b": "Chennai Super Kings:2010", "seed": 7}
    s = ask(client, **q)
    assert s == ask(client, **q)
    assert sum(s["wins"]) <= 5 and len(s["matches"]) == 5
    m = ask(client, "/match", **q, n=3)
    assert (m["winner"], m["margin"]) == (s["matches"][2]["winner"], s["matches"][2]["margin"])
    assert len(m["commentary"]) > 100


def test_a_drafted_xi_plays(client):
    from gully_api import db
    with db.connection() as conn:
        row = conn.execute("SELECT slug, format, xi FROM xi_challenges ORDER BY created_at DESC LIMIT 1").fetchone()
    if row is None:
        pytest.skip("No drafted XI saved")
    b = "Mumbai Indians:best" if row["format"] == "IPL" else "India:best"
    side = ask(client, format=row["format"], a=f"xi:{row['slug']}", b=b)["sides"][0]
    assert side["name"] == "XI 1" and {p["id"] for p in side["xi"]} == {p["id"] for p in row["xi"]}
    wrong = "Test" if row["format"] != "Test" else "ODI"
    ask(client, status=422, format=wrong, a=f"xi:{row['slug']}", b="India:best")


def test_what_it_refuses(client):
    mi = "Mumbai Indians:best"
    ask(client, status=422, a=mi, b=mi)
    for bad in ("Atlantis:2011", "Mumbai Indians:1999", "Mumbai Indians:", "Mumbai Indians:0", "nonsense", "xi:none", "Mumbai Indians:²"):
        ask(client, status=404, a=mi, b=bad)
    ask(client, "/match", status=422, a=mi, b="Chennai Super Kings:best", n=6)


def test_any_players_can_be_a_side(client):
    base = ask(client, "/sides", a="Mumbai Indians:best", b="ids:")
    assert base[1] == {"key": "ids:", "name": "XI 2", "keeper": None, "xi": []}
    ids = [p["id"] for p in base[0]["xi"]]
    kohli, dhoni = "ba607b88", "4a8a2e3b"
    mine = "ids:" + ",".join([*ids[2:], dhoni, kohli])
    s = ask(client, a=mine, b="Mumbai Indians:best", seed=3)
    names = [p["name"] for p in s["sides"][0]["xi"]]
    assert s["sides"][0]["name"] == "XI 1" and len(names) == 11
    assert names[-2:] == ["MS Dhoni", "Virat Kohli"]                # batting where they were put
    both = ask(client, "/sides", a=mine, b=f"ids:{kohli}")
    usual = {p["name"]: p["usual"] for p in both[0]["xi"]}
    assert usual["Virat Kohli"] < usual["MS Dhoni"] < usual["Jasprit Bumrah"]
    assert [x["name"] for x in both] == ["XI 1", "XI 2"]     # the same player may be in both


def test_chosen_sides_it_refuses(client):
    mi, kohli = "Mumbai Indians:best", "ba607b88"
    ask(client, status=422, a=mi, b=f"ids:{kohli}")                 # not eleven yet
    ask(client, "/sides", status=422, a=mi, b=f"ids:{kohli},{kohli}")
    ask(client, "/sides", status=404, a=mi, b=f"ids:{kohli},nobody")
    ids = ",".join(p["id"] for p in ask(client, "/sides", a=mi, b="ids:")[0]["xi"])
    ask(client, status=422, a=mi, b=f"ids:{ids}")                   # the same eleven
    ask(client, "/sides", status=422, a=mi, b=f"ids:{ids},{kohli}")


def test_batting_order_is_played(client):
    ids = [p["id"] for p in ask(client, "/sides", a="Mumbai Indians:best", b="ids:")[0]["xi"]]
    q = {"a": "ids:" + ",".join(reversed(ids)), "b": "Mumbai Indians:best"}     # same eleven, upside down
    m = ask(client, "/match", **q, n=1)
    inns = next(i for i in m["innings"] if i["batting"] == "XI 1")
    assert [b["id"] for b in inns["batting_card"]][:2] == [ids[-1], ids[-2]]


def test_naming_a_side(client):
    ids = [p["id"] for p in ask(client, "/sides", a="Mumbai Indians:best", b="ids:")[0]["xi"]]
    q = {"a": "ids:" + ",".join(reversed(ids)), "b": "ids:" + ",".join(ids), "seed": 5}
    plain, named = ask(client, **q), ask(client, **q, an="  Dad's \n XI ", bn="dad's xi")
    assert [s["name"] for s in named["sides"]] == ["Dad's XI", "dad's xi II"]       # tidied, and told apart
    assert named["wins"] == plain["wins"]                                           # the same cricket
    assert [[i["runs"] for i in m["scores"]] for m in named["matches"]] == [
        [i["runs"] for i in m["scores"]] for m in plain["matches"]]
    m = ask(client, "/match", **q, n=1, an="Dad's XI")
    assert set(m["teams"]) == {"Dad's XI", "XI 2"}
    ask(client, status=422, **q, an="x" * 25)
    # A real team keeps its own name.
    assert ask(client, "/sides", a="Mumbai Indians:best", b="ids:", an="Mine")[0]["name"] == "Mumbai Indians"


def line_up(key, fmt="IPL"):
    """One side with its rated profiles."""
    import psycopg
    from psycopg.rows import dict_row

    from gully_api.settings import settings
    with psycopg.connect(settings.database_url, row_factory=dict_row) as conn:
        return lab_teams._side(conn, fmt, key)


KOHLI = "ba607b88"


def test_a_great_year_rates_above_a_career_and_a_poor_one_below(client):
    from gully_api.sim.profiles import expected
    runs = {}
    for key in (KOHLI, f"{KOHLI}@2016", f"{KOHLI}@2022"):
        side = line_up(f"ids:{key}")
        runs[key[len(KOHLI):]] = expected(side.players[0].bat["middle"])[0]
    assert runs["@2016"] > runs[""] > runs["@2022"]
    assert runs["@2016"] < 1.15 * runs[""]          # one year only moves a player so far


def test_a_years_side_keeps_its_year_when_changed(client):
    side = ask(client, "/sides", a="Royal Challengers Bengaluru:2016", b="Mumbai Indians:best")
    assert {p["year"] for p in side[0]["xi"]} == {2016}
    assert {p["year"] for p in side[1]["xi"]} == {None}
    chosen = "ids:" + ",".join(f"{p['id']}@2016" for p in side[0]["xi"])
    same = ask(client, "/sides", a=chosen, b="Mumbai Indians:best")[0]
    assert [(p["id"], p["year"]) for p in same["xi"]] == [(p["id"], p["year"]) for p in side[0]["xi"]]
    # A year they didn't play in goes on their career.
    assert ask(client, "/sides", a=f"ids:{KOHLI}@1999", b="Mumbai Indians:best")[0]["xi"][0]["year"] is None
    ask(client, "/sides", 422, a=f"ids:{KOHLI}@20x6", b="Mumbai Indians:best")


def test_the_same_players_from_two_years_can_meet(client):
    xi = [p["id"] for p in ask(client, "/sides", a="Mumbai Indians:best", b="Mumbai Indians:2013")[0]["xi"]]
    then, now = ("ids:" + ",".join(f"{i}@{y}" for i in xi) for y in (2013, 2019))
    assert len(ask(client, a=then, b=now)["matches"]) == 5


def test_choosing_who_bats_first(client):
    q = {"a": "Mumbai Indians:2013", "b": "Chennai Super Kings:2010", "seed": 7}
    for first, name in (("a", "Mumbai Indians 2013"), ("b", "Chennai Super Kings 2010")):
        for n in (1, 2):
            m = ask(client, "/match", **q, n=n, first=first)
            assert m["innings"][0]["batting"] == name and m["toss"] is None
    assert ask(client, "/match", **q, n=1)["toss"]
    ask(client, "/match", 422, **q, n=1, first="c")


def test_grounds(client):
    grounds = ask(client, "", format="T20I")["grounds"]
    assert len(grounds) >= 20 and {"high", "low"} <= {g["scoring"] for g in grounds}
    at = {s: next(g for g in grounds if g["scoring"] == s) for s in ("high", "low")}
    q = {"format": "T20I", "a": "India:2024", "b": "Australia:2024"}

    def total(ground):
        return sum(ask(client, "/match", **q, seed=seed, n=n, at=ground["id"])["innings"][0]["runs"]
                   for seed in range(1, 5) for n in range(1, 6))
    assert total(at["high"]) > total(at["low"])
    assert ask(client, **q, at=at["high"]["id"])["ground"] == at["high"]["name"]
    ask(client, status=404, **q, at="nowhere")


def test_every_classic_on_the_page_is_offered(client):
    import re
    from pathlib import Path
    page = (Path(__file__).parents[2] / "web/src/lib/lab-teams.ts").read_text(encoding="utf8")
    classics = re.findall(r'\{ format: "([\w-]+)", a: "([^"]+)", b: "([^"]+)" \}', page)
    assert len(classics) >= 10
    for fmt, a, b in classics:
        assert [len(s["xi"]) for s in ask(client, "/sides", format=fmt, a=a, b=b)] == [11, 11]


MANDHANA = "5d2eda89"


def test_womens_sides(client):
    offered = ask(client, "", format="W-T20I")
    teams = {t["team"]: t for t in offered["teams"]}
    assert set(teams) == set(lab_teams.WOMENS_SIDES)
    assert all(min(t["years"]) >= lab_teams.WOMENS_FROM and not t["best"] for t in teams.values())
    assert len(offered["grounds"]) >= 15
    q = {"format": "W-T20I", "a": "Australia:2020", "b": "India:2020", "seed": 4}
    s = ask(client, **q)
    assert {"Alyssa Healy", "Beth Mooney", "Ellyse Perry"} <= {p["name"] for p in s["sides"][0]["xi"]}
    assert s == ask(client, **q)
    totals = [i["runs"] for m in s["matches"] for i in m["scores"]]
    assert 100 < sum(totals) / len(totals) < 190
    for old in ("Australia:2016", "Australia:best", "Zimbabwe:2026"):
        ask(client, status=404, **{**q, "a": old})


def test_men_and_women_dont_meet(client):
    ask(client, "/sides", status=422, a=f"ids:{MANDHANA}", b="Mumbai Indians:best")
    ask(client, "/sides", status=422, format="W-T20I", a=f"ids:{KOHLI}", b="India:2024")
    assert ask(client, "/sides", format="W-T20I", a=f"ids:{MANDHANA}@2024", b="India:2024")[0]["xi"][0]["year"] == 2024
