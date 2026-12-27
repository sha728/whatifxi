"""What If Lab, team v team: any two sides from any years, played ball by ball by the match engine.

A side is written as text in the address, so a series can be shared:
  "India:2011"            that year's side: its regulars, the better players first
  "Mumbai Indians:best"   the same from everyone with enough matches for them
  "xi:<slug>"             an XI drafted in the XI Builder
  "ids:<id>,<id>,..."     any players at all, in the batting order given (fewer than eleven while choosing)
A side someone put together can be given a name (an, bn); it changes nothing else.
Players are rated on their whole careers, as in the XI Builder, not on that one year. The
real captain of a past side isn't in our data, so neither side gets a captain's edge.
Nothing is stored: the same sides and seed play the same series until the player data
is loaded again."""

import re
import zlib
from collections import defaultdict
from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query

from .db import get_conn
from .lab import LabFormat
from .season.lineup import _normalise, quality, strengths
from .sim import Team, load_env, simulate_match, simulate_test
from .sim.awards import player_of_series
from .sim.profiles import Profile
from .xi.service import (
    DraftError, FORMATS, FULL_MEMBERS, IPL_ALIASES, MAX_OVERSEAS_IPL, _season_year, _summary, profiles,
)

router = APIRouter(prefix="/lab/teams", tags=["lab"])

MATCHES = 5
# A national side's year needs this many matches to be worth offering; an IPL season always counts.
YEAR_MATCHES = {"Test": 4, "ODI": 6, "T20I": 3, "IPL": 1}
# Matches for the side to be in the running for its best XI.
BEST_MATCHES = {"Test": 20, "ODI": 40, "T20I": 20, "IPL": 30}
MAX_KEEPERS, MAX_BOWLERS, MIN_BOWLING = 2, 5, 5

Side = Annotated[str, Query(max_length=320)]
# What someone calls a side they put together.
Name = Annotated[str, Query(max_length=24)]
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
        if fmt != "IPL" and name not in FULL_MEMBERS:
            continue
        squad = out[name]
        squad[0][r["player_id"]] += r["matches"]
        for y, share in _years(fmt, r["season"]).items():
            if y <= date.today().year:
                squad[y][r["player_id"]] += share * r["matches"]
    return out


def _offered(fmt: str, year: int, squad: dict[str, float]) -> bool:
    if year == 0:
        return sum(m >= BEST_MATCHES[fmt] for m in squad.values()) >= 14
    return len(squad) >= 11 and max(squad.values()) >= YEAR_MATCHES[fmt]


@router.get("")
def teams(format: LabFormat, conn=Depends(get_conn)) -> dict[str, Any]:
    """The sides to choose from: each team's years, latest first, and whether it has a best XI."""
    out = []
    for name, squad in _squads(conn, format).items():
        years = sorted((y for y in squad if y and _offered(format, y, squad[y])), reverse=True)
        if years:
            out.append({"team": name, "years": years, "best": _offered(format, 0, squad[0])})
    order = {n: i for i, n in enumerate(FULL_MEMBERS)}
    return {"format": format, "teams": sorted(out, key=lambda t: (order.get(t["team"], 0), t["team"]))}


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
    ids = [i for i in listed.split(",") if i]
    if len(ids) > 11:
        raise HTTPException(422, "A side is eleven players.")
    if len(set(ids)) != len(ids):
        raise HTTPException(422, "The same player can't be in a side twice.")
    known = {r["id"]: r for r in conn.execute(
        "SELECT p.id, p.role, p.gender, coalesce(s.stumpings, 0) AS stumpings FROM players p "
        "LEFT JOIN player_format_stats s ON s.player_id = p.id AND s.format = %s WHERE p.id = ANY(%s) "
        "UNION ALL SELECT DISTINCT ON (id) id, role, 'male', 0 FROM legends WHERE id = ANY(%s)",
        (fmt, ids, ids)).fetchall()}
    if len(known) < len(ids):
        raise HTTPException(404, "One of those players isn't in the records.")
    if any(r["gender"] == "female" for r in known.values()):
        raise HTTPException(422, "The Lab covers men's cricket only for now.")
    keepers = [i for i in ids if known[i]["role"] == "WK"]
    batters = [i for i in ids if known[i]["role"] == "BAT"]
    keeper = max(keepers, key=lambda i: known[i]["stumpings"]) if keepers else batters[-1] if batters else None
    return OWN, ids, keeper


def _side(conn, fmt: str, key: str) -> tuple[str, list[Profile], str | None]:
    who, _, rest = key.rpartition(":")
    build = {"xi": _drafted_side, "ids": _chosen_side}.get(who)
    name, ids, keeper = build(conn, fmt, rest) if build else _squad_side(conn, fmt, who, rest)
    try:
        prof = profiles(conn, fmt, ids)
    except DraftError:          # a legend with no record in this format
        raise HTTPException(422, "One of those players has no record in this format.") from None
    return name, [prof[i] for i in ids], keeper


def _named(conn, fmt: str, a: str, b: str,
           names: tuple[str, str]) -> list[tuple[str, list[Profile], str | None]]:
    """Both sides, each with a name. One someone put together goes by the name they gave it,
    or by its place: the visitor picks both, so neither is "yours"."""
    out = []
    for n, (key, given) in enumerate(zip((a, b), names), 1):
        name, players, keeper = _side(conn, fmt, key)
        out.append((name if name != OWN else _tidy(given) or f"XI {n}", players, keeper))
    if out[0][0].casefold() == out[1][0].casefold():     # the engine tells sides apart by name
        out[1] = (f"{out[1][0]} II", *out[1][1:])
    return out


def _tidy(name: str) -> str:
    return " ".join("".join(c if c.isprintable() else " " for c in name).split())


def _pair(conn, fmt: str, a: str, b: str, names: tuple[str, str]) -> tuple[Team, Team]:
    sides = _named(conn, fmt, a, b, names)
    if any(len(players) < 11 for _, players, _ in sides):
        raise HTTPException(422, "Both sides need eleven players.")
    if [p.id for p in sides[0][1]] == [p.id for p in sides[1][1]]:
        raise HTTPException(422, "Pick two different sides.")
    one, two = (Team(name, players, keeper=keeper) for name, players, keeper in sides)
    return one, two


def _card(key: str, name: str, players: list[Profile], keeper: str | None) -> dict[str, Any]:
    return {"key": key, "name": name, "keeper": keeper,
            "xi": [{"id": p.id, "name": p.name, "role": p.role} for p in players]}


def _with_usual(conn, fmt: str, card: dict[str, Any]) -> dict[str, Any]:
    """Adds where each player usually bats, for putting a side in its usual order."""
    usual = _usual_positions(conn, fmt, [p["id"] for p in card["xi"]])
    for p in card["xi"]:
        p["usual"] = round(usual.get(p["id"], ROLE_POSITION[p["role"]]), 2)
    return card


@router.get("/sides")
def sides(format: LabFormat, a: Side, b: Side, an: Name = "", bn: Name = "",
          conn=Depends(get_conn)) -> list[dict[str, Any]]:
    """Both line-ups before a ball is bowled, for looking over and changing."""
    return [_with_usual(conn, format, _card(k, *s)) for k, s in zip((a, b), _named(conn, format, a, b, (an, bn)))]


def _play(fmt: str, one: Team, two: Team, key: str, n: int):
    env = load_env(FORMATS[fmt].env)
    sim = simulate_test if env.is_test else simulate_match
    return sim(one, two, env, zlib.crc32(f"lab:{fmt}:{key}:{n}".encode()))


@router.get("/series")
def series(format: LabFormat, a: Side, b: Side, seed: Seed = 1, an: Name = "", bn: Name = "",
           conn=Depends(get_conn)) -> dict[str, Any]:
    """Five matches between two sides: the score, each match in brief, and both line-ups."""
    one, two = _pair(conn, format, a, b, (an, bn))
    full = [_play(format, one, two, f"{a}:{b}:{seed}", n).to_dict() for n in range(1, MATCHES + 1)]
    wins = [sum(m["winner"] == t.name for m in full) for t in (one, two)]
    lead = one.name if wins[0] > wins[1] else two.name if wins[1] > wins[0] else None
    return {
        "format": format, "seed": seed, "winner": lead, "wins": wins,
        "sides": [_card(k, t.name, t.players, t.keeper) for k, t in ((a, one), (b, two))],
        "matches": [_summary(m, n) for n, m in enumerate(full, 1)],
        "player_of_series": player_of_series(full, format == "Test"),
    }


@router.get("/match")
def match(format: LabFormat, a: Side, b: Side, n: Annotated[int, Query(ge=1, le=MATCHES)],
          seed: Seed = 1, an: Name = "", bn: Name = "", conn=Depends(get_conn)) -> dict[str, Any]:
    """One match of that series in full: scorecards and every ball."""
    one, two = _pair(conn, format, a, b, (an, bn))
    return _play(format, one, two, f"{a}:{b}:{seed}", n).to_dict()
