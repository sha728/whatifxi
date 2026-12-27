"""What If Lab, team v team: any two sides from any years, played ball by ball by the match engine.

A side is written as text in the address, so a series can be shared:
  "India:2011"            that year's side: its regulars, the better players first
  "Mumbai Indians:best"   the same from everyone with enough matches for them
  "xi:<slug>"             an XI drafted in the XI Builder
  "ids:<id>,<id>@2016"    any players at all, in the batting order given (fewer than eleven while
                          choosing); "@2016" rates that player on that year
A side someone put together can be given a name (an, bn); it changes nothing else.
A year's side is rated on that year (sim/years.py), everyone else on their whole career, as
in the XI Builder. The match can be put on a real ground, and either side sent in to bat. The
real captain of a past side isn't in our data, so neither side gets a captain's edge.
Nothing is stored: the same sides and seed play the same series until the player data
is loaded again."""

import re
import zlib
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query

from .db import get_conn
from .lab import LabFormat, check_side
from .season.lineup import _normalise, quality, strengths
from .sim import Team, load_env, simulate_match, simulate_test
from .sim.awards import player_of_series
from .sim.profiles import Profile
from .sim.years import Tally, in_year
from .xi.service import (
    DraftError, FULL_MEMBERS, IPL_ALIASES, IPL_SEASON_YEAR, MAX_OVERSEAS_IPL, PLAYABLE, _season_year, _summary, profiles,
)

router = APIRouter(prefix="/lab/teams", tags=["lab"])

MATCHES = 5
# A national side's year needs this many matches to be worth offering; an IPL season always counts.
YEAR_MATCHES = {"Test": 4, "ODI": 6, "T20I": 3, "IPL": 1, "W-T20I": 3}
# Matches for the side to be in the running for its best XI.
BEST_MATCHES = {"Test": 20, "ODI": 40, "T20I": 20, "IPL": 30}
# Where women's T20Is have mostly been qualifiers between smaller sides, whose low totals say
# little about the ground.
QUALIFIER_CITIES = ["Dubai", "Abu Dhabi", "Sharjah", "Harare", "Bulawayo"]
# The women's T20I sides the engine is fitted on, from when nearly all their matches are in the
# records. No all-time sides: too much of what came before 2017 is missing.
WOMENS_SIDES = ["India", "Australia", "England", "South Africa", "New Zealand", "Pakistan",
                "Sri Lanka", "West Indies", "Bangladesh", "Ireland"]
WOMENS_FROM = 2018
# Grounds to choose from: the most used, among those that have staged Tests, the IPL or the WPL.
GROUNDS = 30
# A total moves with boundary rates to this power (scripts/ground_fit.py).
ELASTICITY = {"IPL": 0.40, "T20I": 0.40, "ODI": 0.42, "Test": 0.38, "W-T20I": 0.46}
K_GROUND = 15       # matches of "an average ground" behind each ground's record
MAX_KEEPERS, MAX_BOWLERS, MIN_BOWLING = 2, 5, 5

Side = Annotated[str, Query(max_length=320)]
# What someone calls a side they put together.
Name = Annotated[str, Query(max_length=24)]
Venue = Annotated[str, Query(max_length=80)]
First = Literal["", "a", "b"]
Seed = Annotated[int, Query(ge=1, le=999_999)]


def _years(fmt: str, season: str) -> dict[int, float]:
    """The years a season belongs to, and how much it counts there. An IPL season is one
    year. For nations "2010/11" is the winter between two years, more of it in the second."""
    if fmt == "IPL" or "/" not in season:
        return {_season_year(fmt, season): 1.0}
    y = int(season[:4])
    return {y: 0.35, y + 1: 0.65}


def _squads(conn, fmt: str, team: str | None = None) -> dict[str, dict[int, dict[str, float]]]:
    """team -> year -> player -> matches (year 0: all of them)."""
    names = [team, *(old for old, new in IPL_ALIASES.items() if new == team)] if team else None
    out: dict = defaultdict(lambda: defaultdict(lambda: defaultdict(float)))
    for r in conn.execute(
            "SELECT player_id, season, team, matches FROM player_teams WHERE format = %s "
            "AND (%s::text[] IS NULL OR team = ANY(%s))", (fmt, names, names)).fetchall():
        name = IPL_ALIASES.get(r["team"], r["team"])
        if fmt != "IPL" and name not in (WOMENS_SIDES if fmt == "W-T20I" else FULL_MEMBERS):
            continue
        squad = out[name]
        squad[0][r["player_id"]] += r["matches"]
        for y, share in _years(fmt, r["season"]).items():
            if y <= date.today().year:
                squad[y][r["player_id"]] += share * r["matches"]
    return out


def _offered(fmt: str, year: int, squad: dict[str, float]) -> bool:
    if fmt == "W-T20I" and year < WOMENS_FROM:
        return False
    if year == 0:
        return sum(m >= BEST_MATCHES[fmt] for m in squad.values()) >= 14
    return len(squad) >= 11 and max(squad.values()) >= YEAR_MATCHES[fmt]


@router.get("")
def teams(format: LabFormat, conn=Depends(get_conn)) -> dict[str, Any]:
    """What there is to choose from: each team's years, latest first, whether it has a best XI,
    and the grounds."""
    out = []
    for name, squad in _squads(conn, format).items():
        years = sorted((y for y in squad if y and _offered(format, y, squad[y])), reverse=True)
        if years:
            out.append({"team": name, "years": years, "best": _offered(format, 0, squad[0])})
    order = {n: i for i, n in enumerate(FULL_MEMBERS)}
    grounds = [{"id": g["id"], "name": g["name"], "city": g["city"],
                "scoring": "high" if g["ratio"] >= 1.03 else "low" if g["ratio"] <= 0.97 else None}
               for g in _grounds(conn, format)]
    return {"format": format, "grounds": grounds, "teams": sorted(out, key=lambda t: (order.get(t["team"], 0), t["team"]))}


def pick(players: list[dict], overseas_cap: bool) -> list[dict]:
    """Eleven, best ``rank`` first, never taking someone who leaves no room for a keeper
    and five bowlers. A squad that can't manage that fields its next best."""
    ranked = sorted(players, key=lambda p: (-p["rank"], p["id"]))
    xi: list[dict] = []

    def allowed(p: dict) -> bool:
        return not (overseas_cap and p["overseas"] and sum(q["overseas"] for q in xi) >= MAX_OVERSEAS_IPL)

    for p in ranked:
        if len(xi) == 11:
            break
        trial = [*xi, p]
        n = {role: sum(q["role"] == role for q in trial) for role in ("WK", "AR", "BOWL")}
        needs = (not any(q["keeps"] for q in trial)) + max(0, MIN_BOWLING - n["AR"] - n["BOWL"])
        if allowed(p) and n["WK"] <= MAX_KEEPERS and n["BOWL"] <= MAX_BOWLERS and needs <= 11 - len(trial):
            xi = trial
    for p in ranked:
        if len(xi) == 11:
            break
        if p not in xi and allowed(p):
            xi.append(p)
    return xi


def _usual_positions(conn, fmt: str, ids: list[str]) -> dict[str, float]:
    return {r["player_id"]: float(r["pos"]) for r in conn.execute(
        "SELECT player_id, sum(value::int * bat_innings)::float / sum(bat_innings) AS pos FROM player_splits "
        "WHERE format = %s AND split = 'position' AND bat_innings > 0 AND player_id = ANY(%s) GROUP BY 1",
        (fmt, ids)).fetchall()}


def _squad_side(conn, fmt: str, team: str, when: str) -> tuple[str, list[str], str | None]:
    year = 0 if when == "best" else int(when) if re.fullmatch(r"[12]\d{3}", when, re.ASCII) else None
    squad = _squads(conn, fmt, team).get(team, {}).get(year) if year is not None else None
    if not squad or not _offered(fmt, year, squad):
        raise HTTPException(404, "That side isn't in the records.")
    if year == 0:
        squad = {i: m for i, m in squad.items() if m >= BEST_MATCHES[fmt]}
    ids = list(squad)
    prof = profiles(conn, fmt, ids)
    if year:
        _in_their_year(conn, fmt, prof, dict.fromkeys(ids, year))
    # Some batters are listed as keepers from a few matches with the gloves (Rahul Dravid in
    # Tests): the side's keeper should be someone with stumpings to show for it.
    info = {r["id"]: r for r in conn.execute(
        "SELECT p.id, p.country, coalesce(s.stumpings * 25 >= s.matches, false) AS regular, "
        "s.runs::float / greatest(s.bat_innings - s.not_outs + 5, 10) AS avg FROM players p "
        "LEFT JOIN player_format_stats s ON s.player_id = p.id AND s.format = %s WHERE p.id = ANY(%s)",
        (fmt, ids)).fetchall()}
    regulars = any(prof[i].role == "WK" and info[i]["regular"] for i in ids)
    players = {}
    for i in ids:
        bat, bowl = strengths(prof[i])
        if fmt == "Test" and prof[i].role != "BOWL":    # how fast they score hardly matters in a Test
            bat = info[i]["avg"]
        players[i] = {"id": i, "role": prof[i].role, "bat": bat, "bowl": bowl,
                      "keeps": prof[i].role == "WK" and (info[i]["regular"] or not regulars),
                      "overseas": (info[i]["country"] or "India") != "India"}
    _normalise(players)
    most = max(squad.values())
    for i, p in players.items():        # who played most and who was best, about equally
        p["rank"] = (squad[i] / most) ** 0.5 + quality(p)
    xi = pick(list(players.values()), fmt == "IPL")
    if len(xi) < 11:
        raise HTTPException(422, f"{team} didn't have eleven players to pick from then.")
    # In the order they usually bat in this format.
    usual = _usual_positions(conn, fmt, ids)
    xi.sort(key=lambda p: (usual.get(p["id"], 11.0), -p["bat"]))
    keepers = [p for p in xi if p["keeps"]]
    keeper = max(keepers, key=lambda p: squad[p["id"]])["id"] if keepers else None
    return (team if year == 0 else f"{team} {year}"), [p["id"] for p in xi], keeper


# Stands in for the name of a side someone put together, until _named gives it one.
OWN = ""


def _drafted_side(conn, fmt: str, slug: str) -> tuple[str, list[str], str | None]:
    row = conn.execute("SELECT format, picks, xi FROM xi_challenges WHERE slug = %s", (slug,)).fetchone()
    if row is None:
        raise HTTPException(404, "That drafted XI isn't in the records.")
    if row["format"] != fmt:
        raise HTTPException(422, f"That XI was drafted for {row['format']} cricket.")
    xi = sorted(row["xi"], key=lambda p: p.get("order", 0))
    return OWN, [p["id"] for p in xi], next((p["id"] for p in xi if p["role"] == "WK"), None)


# Where someone bats when we have no innings of theirs in the format to go by.
ROLE_POSITION = {"BAT": 4.0, "WK": 6.0, "AR": 7.0, "BOWL": 10.0}


def _chosen_side(conn, fmt: str, listed: str) -> tuple[str, list[str], str | None]:
    """Any players at all, batting in the order given. No rules on roles or overseas
    players: what if is the point. Without a keeper, the last batter takes the gloves."""
    ids = list(_asked_years(listed))
    if len(ids) > 11:
        raise HTTPException(422, "A side is eleven players.")
    if len(ids) < sum(bool(i) for i in listed.split(",")):
        raise HTTPException(422, "The same player can't be in a side twice.")
    known = {r["id"]: r for r in conn.execute(
        "SELECT p.id, p.role, p.gender, coalesce(s.stumpings, 0) AS stumpings FROM players p "
        "LEFT JOIN player_format_stats s ON s.player_id = p.id AND s.format = %s WHERE p.id = ANY(%s) "
        "UNION ALL SELECT DISTINCT ON (id) id, role, 'male', 0 FROM legends WHERE id = ANY(%s)",
        (fmt, ids, ids)).fetchall()}
    if len(known) < len(ids):
        raise HTTPException(404, "One of those players isn't in the records.")
    check_side(fmt, {r["gender"] for r in known.values()})
    keepers = [i for i in ids if known[i]["role"] == "WK"]
    batters = [i for i in ids if known[i]["role"] == "BAT"]
    keeper = max(keepers, key=lambda i: known[i]["stumpings"]) if keepers else batters[-1] if batters else None
    return OWN, ids, keeper


def _asked_years(listed: str) -> dict[str, int | None]:
    """player -> the year asked for them, from "<id>,<id>@2016"."""
    out: dict[str, int | None] = {}
    for part in filter(None, listed.split(",")):
        pid, _, year = part.partition("@")
        if year and not re.fullmatch(r"[12]\d{3}", year, re.ASCII):
            raise HTTPException(422, "That isn't a year.")
        out[pid] = int(year) if year else None
    return out


def _in_their_year(conn, fmt: str, prof: dict[str, Profile], years: dict[str, int]) -> dict[str, int]:
    """Moves each profile to the player's asked year, in place. Returns the years that
    had enough cricket in them to go on."""
    fam = PLAYABLE[fmt].stats
    average = _averages(conn, fam)
    tallies: dict[str, list[Tally]] = {i: [Tally() for _ in range(4)] for i in years}
    for r in conn.execute(
            "SELECT player_id, season, balls_faced, runs, bat_innings - not_outs AS outs, balls_bowled, "
            "runs_conceded, wickets FROM player_season_stats WHERE format = %s AND player_id = ANY(%s)",
            (fam, list(years))).fetchall():
        bat_year, bat_all, bowl_year, bowl_all = tallies[r["player_id"]]
        bat_avg, bowl_avg = average[r["season"]]
        # An IPL season is one year; the other cricket of a winter falls across two.
        kind = "IPL" if fmt == "IPL" and r["season"] in IPL_SEASON_YEAR else "T20I"
        share = _years(kind, r["season"]).get(years[r["player_id"]], 0.0)
        for tally, part in ((bat_all, 1.0), (bat_year, share)):
            tally.add(r["balls_faced"], r["runs"], r["outs"], bat_avg, part)
        for tally, part in ((bowl_all, 1.0), (bowl_year, share)):
            tally.add(r["balls_bowled"], r["runs_conceded"], r["wickets"], bowl_avg, part)
    rated = {}
    for pid, (bat_year, bat_all, bowl_year, bowl_all) in tallies.items():
        moved = in_year(prof[pid], fam, (bat_year, bat_all), (bowl_year, bowl_all))
        if moved:
            prof[pid] = moved
            rated[pid] = years[pid]
    return rated


_kept_averages: dict[str, tuple[date, dict]] = {}


def _averages(conn, fam: str) -> dict[str, tuple[tuple[float, float], tuple[float, float]]]:
    """season -> runs and wickets a ball, for batters and for bowlers. Worked out once a day."""
    kept = _kept_averages.get(fam)
    if kept is None or kept[0] != date.today():
        rows = conn.execute(
            "SELECT season, sum(runs)::float / greatest(sum(balls_faced), 1) AS r, "
            "sum(bat_innings - not_outs)::float / greatest(sum(balls_faced), 1) AS o, "
            "sum(runs_conceded)::float / greatest(sum(balls_bowled), 1) AS c, "
            "sum(wickets)::float / greatest(sum(balls_bowled), 1) AS w "
            "FROM player_season_stats WHERE format = %s GROUP BY season", (fam,)).fetchall()
        kept = _kept_averages[fam] = (date.today(), {x["season"]: ((x["r"], x["o"]), (x["c"], x["w"])) for x in rows})
    return kept[1]


@dataclass
class LabSide:
    key: str
    name: str
    players: list[Profile]
    keeper: str | None
    years: dict[str, int] = field(default_factory=dict)     # who is rated on one year, and which


def _side(conn, fmt: str, key: str) -> LabSide:
    who, _, rest = key.rpartition(":")
    build = {"xi": _drafted_side, "ids": _chosen_side}.get(who)
    name, ids, keeper = build(conn, fmt, rest) if build else _squad_side(conn, fmt, who, rest)
    try:
        prof = profiles(conn, fmt, ids)
    except DraftError:          # a legend with no record in this format
        raise HTTPException(422, "One of those players has no record in this format.") from None
    asked = _asked_years(rest) if who == "ids" else {} if build or rest == "best" else dict.fromkeys(ids, int(rest))
    asked = {i: y for i, y in asked.items() if y and not i.startswith("L-")}
    years = _in_their_year(conn, fmt, prof, asked) if asked else {}
    return LabSide(key, name, [prof[i] for i in ids], keeper, years)


def _named(conn, fmt: str, a: str, b: str, names: tuple[str, str]) -> list[LabSide]:
    """Both sides, each with a name. One someone put together goes by the name they gave it,
    or by its place: the visitor picks both, so neither is "yours"."""
    out = [_side(conn, fmt, a), _side(conn, fmt, b)]
    for n, (side, given) in enumerate(zip(out, names), 1):
        if side.name == OWN:
            side.name = _tidy(given) or f"XI {n}"
    if out[0].name.casefold() == out[1].name.casefold():     # the engine tells sides apart by name
        out[1].name += " II"
    return out


def _tidy(name: str) -> str:
    return " ".join("".join(c if c.isprintable() else " " for c in name).split())


def _pair(conn, fmt: str, a: str, b: str, names: tuple[str, str]) -> list[LabSide]:
    sides = _named(conn, fmt, a, b, names)
    if any(len(s.players) < 11 for s in sides):
        raise HTTPException(422, "Both sides need eleven players.")
    if len({tuple((p.id, s.years.get(p.id)) for p in s.players) for s in sides}) == 1:
        raise HTTPException(422, "Pick two different sides.")
    return sides


def _card(side: LabSide) -> dict[str, Any]:
    return {"key": side.key, "name": side.name, "keeper": side.keeper,
            "xi": [{"id": p.id, "name": p.name, "role": p.role, "year": side.years.get(p.id)} for p in side.players]}


def _with_usual(conn, fmt: str, card: dict[str, Any]) -> dict[str, Any]:
    """Adds where each player usually bats, for putting a side in its usual order."""
    usual = _usual_positions(conn, fmt, [p["id"] for p in card["xi"]])
    for p in card["xi"]:
        p["usual"] = round(usual.get(p["id"], ROLE_POSITION[p["role"]]), 2)
    return card


def _grounds(conn, fmt: str) -> list[dict[str, Any]]:
    """The grounds to choose from, most used first, and how their first-innings totals
    compare with the format's average (``ratio``). Recent matches are set against recent
    ones and count double; few matches leave a ground close to average."""
    rows = conn.execute(
        "SELECT v.id, v.name, v.city, f.matches AS n, f.avg_first_innings AS total, "
        "coalesce(f.matches_recent, 0) AS n_now, f.avg_first_innings_recent AS total_now, "
        "EXISTS (SELECT 1 FROM venue_format_stats t WHERE t.venue_id = v.id AND t.format IN ('Test', 'IPL', 'WPL')) AS top "
        "FROM venue_format_stats f JOIN venues v ON v.id = f.venue_id "
        "WHERE f.format = %s AND f.avg_first_innings IS NOT NULL AND NOT coalesce(v.city = ANY(%s), false) "
        "ORDER BY f.matches DESC, v.id", (fmt, QUALIFIER_CITIES if fmt == "W-T20I" else [])).fetchall()
    rows = [r for r in rows if r["top"]]
    now = [r for r in rows if r["n_now"] and r["total_now"]]
    mean = sum(r["total"] * r["n"] for r in rows) / max(sum(r["n"] for r in rows), 1)
    mean_now = sum(r["total_now"] * r["n_now"] for r in now) / max(sum(r["n_now"] for r in now), 1)
    out = []
    for r in rows[:GROUNDS]:
        n_now = r["n_now"] if r["total_now"] else 0
        above = r["n"] * (r["total"] / mean - 1) + (n_now * (r["total_now"] / mean_now - 1) if n_now else 0.0)
        ratio = 1 + above / (r["n"] + n_now + K_GROUND)
        out.append({"id": r["id"], "name": r["name"], "city": r["city"], "ratio": ratio})
    return out


def _ground(conn, fmt: str, at: str) -> dict[str, Any] | None:
    if not at:
        return None
    found = next((g for g in _grounds(conn, fmt) if g["id"] == at), None)
    if found is None:
        raise HTTPException(404, "That ground isn't one to choose from in this format.")
    return found


def _tidy(name: str) -> str:
    return " ".join("".join(c if c.isprintable() else " " for c in name).split())


@router.get("/sides")
def sides(format: LabFormat, a: Side, b: Side, an: Name = "", bn: Name = "",
          conn=Depends(get_conn)) -> list[dict[str, Any]]:
    """Both line-ups before a ball is bowled, for looking over and changing."""
    return [_with_usual(conn, format, _card(s)) for s in _named(conn, format, a, b, (an, bn))]


class Series:
    """What's being played, from the address: two sides, a seed, and where and how."""

    def __init__(self, format: LabFormat, a: Side, b: Side, seed: Seed = 1, an: Name = "", bn: Name = "",
                 at: Venue = "", first: First = "", conn=Depends(get_conn)):
        self.format, self.seed = format, seed
        self.sides = _pair(conn, format, a, b, (an, bn))
        self.ground = _ground(conn, format, at)
        self._teams = [Team(s.name, s.players, keeper=s.keeper) for s in self.sides]
        self._key = f"lab:{format}:{a}:{b}:{seed}"
        self._how = {"bat_first": {"a": 0, "b": 1}.get(first),
                     "ground": self.ground["ratio"] ** (1 / ELASTICITY[format]) if self.ground else 1.0}

    def play(self, n: int) -> dict[str, Any]:
        env = load_env(PLAYABLE[self.format].env)
        sim = simulate_test if env.is_test else simulate_match
        return sim(*self._teams, env, zlib.crc32(f"{self._key}:{n}".encode()), **self._how).to_dict()


@router.get("/series")
def series(s: Annotated[Series, Depends()]) -> dict[str, Any]:
    """Five matches between two sides: the score, each match in brief, and both line-ups."""
    full = [s.play(n) for n in range(1, MATCHES + 1)]
    wins = [sum(m["winner"] == side.name for m in full) for side in s.sides]
    lead = s.sides[0].name if wins[0] > wins[1] else s.sides[1].name if wins[1] > wins[0] else None
    return {
        "format": s.format, "seed": s.seed, "winner": lead, "wins": wins,
        "ground": s.ground and s.ground["name"],
        "sides": [_card(side) for side in s.sides],
        "matches": [_summary(m, n) for n, m in enumerate(full, 1)],
        "player_of_series": player_of_series(full, s.format == "Test"),
    }


@router.get("/match")
def match(s: Annotated[Series, Depends()], n: Annotated[int, Query(ge=1, le=MATCHES)]) -> dict[str, Any]:
    """One match of that series in full: scorecards and every ball."""
    return s.play(n)
