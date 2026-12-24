"""Player search and profile endpoints (read-only, pre-aggregated tables)."""

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from . import matchups as mu
from .db import get_conn
from .xi.service import IPL_ALIASES

router = APIRouter(prefix="/players", tags=["players"])

# Women's cricket has formats of its own (W-ODI, W-T20I, WPL, W-T20: all women's T20).
Format = Literal["Test", "ODI", "T20I", "IPL", "T20", "W-ODI", "W-T20I", "WPL", "W-T20"]
FORMAT_ORDER = "ARRAY['Test','ODI','T20I','IPL','T20','W-ODI','W-T20I','WPL','W-T20']"
Gender = Literal["male", "female"]
WOMENS_FORMATS = ("W-ODI", "W-T20I", "WPL", "W-T20")


def main_format_sql(player_col: str) -> str:
    """A player's main format as a column, the same pick as resolve_format: most
    matches, a format of its own before the all-T20 roll-up, ties in FORMAT_ORDER."""
    return (f"(SELECT m.format FROM player_format_stats m WHERE m.player_id = {player_col} "
            f"ORDER BY m.format IN ('T20', 'W-T20'), m.matches DESC, array_position({FORMAT_ORDER}, m.format) "
            "LIMIT 1)")
Role = Literal["BAT", "BOWL", "AR", "WK"]


class PlayerSummary(BaseModel):
    id: str
    name: str                  # Cricsheet name (initials)
    full_name: str | None      # from Wikidata, when known
    unique_name: str | None
    country: str | None
    role: Role
    capped: bool
    era_start: int | None
    era_end: int | None
    matches: int
    gender: Gender = "male"
    # Headline numbers for the requested format (null when no format filter).
    format_matches: int | None = None
    runs: int | None = None
    bat_avg: float | None = None
    bat_sr: float | None = None
    wickets: int | None = None
    bowl_econ: float | None = None
    # The format their page opens on: links in that format can use the plain address.
    main_format: str | None = None


class SearchResult(BaseModel):
    total: int
    items: list[PlayerSummary]


class Player(BaseModel):
    id: str
    name: str
    full_name: str | None
    wikipedia_title: str | None
    unique_name: str | None
    cricinfo_id: str | None
    country: str | None
    role: Role
    batting_hand: str | None      # 'L' / 'R'
    bowling_style: str | None     # 'pace' / 'spin'
    bowling_arm: str | None = None
    bowling_type: str | None = None   # e.g. 'left-arm orthodox', 'fast-medium'
    is_overseas_for_ipl: bool | None
    capped: bool
    era_start: int | None
    era_end: int | None
    matches: int
    gender: Gender = "male"
    source: str


class Portrait(BaseModel):
    """A freely licensed photo on Wikimedia Commons and the credit it must carry."""
    file: str
    author: str
    licence: str
    licence_url: str | None


class TeamSpan(BaseModel):
    """A side they played for in a format, and when."""
    format: str
    team: str
    first: str
    last: str
    matches: int


class PlayerProfile(BaseModel):
    player: Player
    portrait: Portrait | None = None
    teams: list[TeamSpan] = []
    formats: list[dict[str, Any]]
    seasons: list[dict[str, Any]]
    phases: list[dict[str, Any]]
    dismissals: list[dict[str, Any]]
    venues: list[dict[str, Any]]
    # Against pace and spin (batting), left- and right-handers (bowling), per format
    # family (Test, ODI, all T20): see matchups.py.
    matchups: list[mu.Matchup] = []


Sort = Literal["matches", "runs", "bat_avg", "bat_sr", "wickets", "bowl_econ"]

# Averages, strike rates and economy rates mean little over a handful of games, so
# ranking by them only counts players past a minimum: (column, at least) per format.
# Test careers are longer, ODI ones in between, T20 ones shortest.
_LONG = {"bat_avg": ("bat_innings", 20), "bat_sr": ("balls_faced", 1000), "bowl_econ": ("balls_bowled", 2000)}
_ODI = {"bat_avg": ("bat_innings", 20), "bat_sr": ("balls_faced", 500), "bowl_econ": ("balls_bowled", 600)}
_T20 = {"bat_avg": ("bat_innings", 10), "bat_sr": ("balls_faced", 250), "bowl_econ": ("balls_bowled", 300)}
QUALIFY: dict[str, dict[str, tuple[str, int]]] = {
    "Test": _LONG, "ODI": _ODI, "W-ODI": _ODI,
    "T20I": _T20, "T20": _T20, "IPL": _T20, "W-T20I": _T20, "W-T20": _T20, "WPL": _T20,
}


@router.get("/countries", response_model=list[str])
def list_countries(
    conn=Depends(get_conn), gender: Gender | None = None, format: Format | None = None,
) -> list[str]:
    """Every country with a player in the records (in ``format``, when given), A to Z,
    for the players filter: picking one always finds someone."""
    rows = conn.execute(
        "SELECT DISTINCT p.country FROM players p "
        "WHERE p.country IS NOT NULL AND (%(gender)s::text IS NULL OR p.gender = %(gender)s) "
        "AND (%(format)s::text IS NULL OR EXISTS (SELECT 1 FROM player_format_stats s "
        "WHERE s.player_id = p.id AND s.format = %(format)s)) ORDER BY p.country",
        {"gender": gender, "format": format},
    ).fetchall()
    return [r["country"] for r in rows]


@router.get("", response_model=SearchResult)
def search_players(
    conn=Depends(get_conn),
    q: Annotated[str | None, Query(min_length=2, max_length=60)] = None,
    country: str | None = None,
    role: Role | None = None,
    format: Format | None = None,
    gender: Gender | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    sort: Sort = "matches",
    order: Literal["asc", "desc"] | None = None,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> SearchResult:
    """Fuzzy name search (pg_trgm word similarity) with optional filters.

    Without ``q``, players are ordered by ``sort`` (matches by default; the other
    stats apply when a format is given). Economy ranks lowest first, the rest highest
    first, unless ``order`` says otherwise; average, strike rate and economy only
    count players who qualify (QUALIFY), whichever way they are ranked.
    """
    where: list[str] = []
    params: dict[str, Any] = {"limit": limit, "offset": offset, "q": q, "format": format}

    if q:
        # word_similarity lets "kohli" match "V Kohli"; ILIKE catches short exact substrings.
        where.append("(%(q)s <%% p.name OR %(q)s <%% p.unique_name OR %(q)s <%% p.full_name "
                     "OR p.name ILIKE '%%' || %(q)s || '%%' OR p.full_name ILIKE '%%' || %(q)s || '%%')")
        # Ties (e.g. two players called Rohit Sharma) fall back to matches played.
        score = ("greatest(word_similarity(%(q)s, p.name), "
                 "word_similarity(%(q)s, coalesce(p.unique_name, '')), "
                 "word_similarity(%(q)s, coalesce(p.full_name, ''))) DESC, ")
    else:
        score = ""
    if country:
        where.append("p.country ILIKE %(country)s")
        params["country"] = country
    if role:
        where.append("p.role = %(role)s")
        params["role"] = role
    if gender:
        where.append("p.gender = %(gender)s")
        params["gender"] = gender

    if format:
        join = "JOIN player_format_stats s ON s.player_id = p.id AND s.format = %(format)s"
        stat_cols = ("s.matches AS format_matches, s.runs, s.bat_avg, s.bat_sr, "
                     "s.wickets, s.bowl_econ")
        if sort in ("bat_avg", "bat_sr", "bowl_econ"):
            col, minimum = QUALIFY[format][sort]
            where.append(f"s.{col} >= %(minimum)s AND s.{sort} IS NOT NULL")
            params["minimum"] = minimum
        direction = order or ("asc" if sort == "bowl_econ" else "desc")
        order_matches = f"s.{sort} {direction.upper()} NULLS LAST"
    else:
        join = ""
        stat_cols = "NULL::int AS format_matches"
        # The other stats need a format; matches can still run either way.
        order_matches = f"p.matches {'ASC' if order == 'asc' and sort == 'matches' else 'DESC'}"

    where_sql = ("WHERE " + " AND ".join(where)) if where else ""
    sql = f"""
        SELECT p.id, p.name, p.full_name, p.unique_name, p.country, p.role, p.capped,
               p.era_start, p.era_end, p.matches, p.gender, {stat_cols},
               {main_format_sql("p.id")} AS main_format,
               count(*) OVER () AS total
        FROM players p {join}
        {where_sql}
        ORDER BY {score}{order_matches}, p.name
        LIMIT %(limit)s OFFSET %(offset)s
    """
    rows = conn.execute(sql, params).fetchall()
    total = rows[0]["total"] if rows else 0
    return SearchResult(total=total, items=[PlayerSummary(**r) for r in rows])


@router.get("/{player_id}", response_model=PlayerProfile)
def get_player(
    player_id: str,
    conn=Depends(get_conn),
    format: Format | Literal["main"] | None = None,
) -> PlayerProfile:
    """Profile: identity plus career stats by format, by season, and by phase.

    ``format`` narrows the season, phase, dismissal and ground lists (career-by-format
    is always full). ``main``, or a format they never played, means their main one:
    a profile page shows one format at a time, and the full set is five times the
    data for nothing.
    """
    player = conn.execute(
        "SELECT id, name, full_name, wikipedia_title, unique_name, cricinfo_id, country, role, batting_hand, "
        "bowling_style, bowling_arm, bowling_type, is_overseas_for_ipl, capped, era_start, era_end, matches, gender, source "
        "FROM players WHERE id = %s",
        (player_id,),
    ).fetchone()
    if player is None:
        raise HTTPException(status_code=404, detail="Player not found")

    formats = conn.execute(
        "SELECT * FROM player_format_stats WHERE player_id = %(id)s "
        f"ORDER BY array_position({FORMAT_ORDER}, format)",
        {"id": player_id},
    ).fetchall()
    if format is not None:
        format = resolve_format(format, formats)
    fmt_filter = "AND format = %(format)s" if format else ""
    params = {"id": player_id, "format": format}
    seasons = conn.execute(
        f"SELECT * FROM player_season_stats WHERE player_id = %(id)s {fmt_filter} "
        "ORDER BY format, season",
        params,
    ).fetchall()
    phases = conn.execute(
        f"SELECT {PHASE_COLS} FROM player_phase_stats WHERE player_id = %(id)s {fmt_filter} "
        "ORDER BY format, role, array_position(ARRAY['PP','middle','death'], phase)",
        params,
    ).fetchall()
    dismissals = conn.execute(
        f"SELECT format, kind, n FROM player_dismissals WHERE player_id = %(id)s {fmt_filter} "
        "ORDER BY format, n DESC",
        params,
    ).fetchall()
    # Venues with a meaningful sample: 3+ innings or 10+ overs bowled.
    venues = conn.execute(
        f"SELECT s.*, v.name AS venue_name, v.city FROM player_venue_stats s "
        f"JOIN venues v ON v.id = s.venue_id WHERE s.player_id = %(id)s "
        f"{'AND s.format = %(format)s' if format else ''} "
        "AND (s.bat_innings >= 3 OR s.balls_bowled >= 60) ORDER BY s.format, s.runs DESC",
        params,
    ).fetchall()

    # Photo: only once `gully-pipeline portraits` has made the table.
    portrait = None
    if conn.execute("SELECT to_regclass('player_portraits') IS NOT NULL AS ok").fetchone()["ok"]:
        portrait = conn.execute(
            "SELECT file, author, licence, licence_url FROM player_portraits WHERE player_id = %s",
            (player_id,)).fetchone()
    # Sides they played for, most matches first: who they are, in a line.
    teams = conn.execute(
        "SELECT format, team, min(season) AS first, max(season) AS last, sum(matches)::int AS matches "
        "FROM player_teams WHERE player_id = %s GROUP BY format, team ORDER BY matches DESC",
        (player_id,)).fetchall()

    strip = lambda rows: [{k: v for k, v in r.items() if k != "player_id"} for r in rows]  # noqa: E731
    return PlayerProfile(
        player=Player(**player),
        portrait=Portrait(**portrait) if portrait else None,
        teams=merge_renamed(teams),
        formats=strip(formats),
        seasons=strip(seasons),
        phases=strip(phases),
        dismissals=dismissals,
        venues=strip(venues),
        matchups=mu.for_player(conn, player_id),
    )


def resolve_format(asked: str, formats: list[dict[str, Any]]) -> str | None:
    """The format to narrow a profile to: the one asked for if they played it, else
    their main one, the format with most matches, preferring a format of its own over
    the all-T20 roll-up (as the site's mainFormat does)."""
    played = [f["format"] for f in formats]
    if asked in played:
        return asked
    own = [f for f in formats if f["format"] not in ("T20", "W-T20")] or formats
    return max(own, key=lambda f: f["matches"])["format"] if own else None


def format_or_main(conn, player_id: str, asked: str) -> str:
    """The format a player's rivals, splits or ranks are for: the one asked, or with
    ``main`` their main format, so a page can ask for all of them at once."""
    if asked != "main":
        return asked
    formats = conn.execute(
        "SELECT format, matches FROM player_format_stats WHERE player_id = %(id)s "
        f"ORDER BY array_position({FORMAT_ORDER}, format)",
        {"id": player_id},
    ).fetchall()
    fmt = resolve_format(asked, formats)
    if fmt is None:
        raise HTTPException(status_code=404, detail="no stats for this player")
    return fmt


def merge_renamed(rows: list[dict[str, Any]]) -> list[TeamSpan]:
    """One line per franchise: Royal Challengers Bangalore and Bengaluru are one
    side, under today's name."""
    merged: dict[tuple[str, str], dict[str, Any]] = {}
    for r in rows:
        key = (r["format"], IPL_ALIASES.get(r["team"], r["team"]))
        m = merged.get(key)
        if m is None:
            merged[key] = {**r, "team": key[1]}
        else:
            m["first"], m["last"] = min(m["first"], r["first"]), max(m["last"], r["last"])
            m["matches"] += r["matches"]
    return [TeamSpan(**m) for m in sorted(merged.values(), key=lambda m: -m["matches"])]


# Phase columns shown to users (the exp_*/lexp_* columns are simulator inputs).
PHASE_COLS = ", ".join([
    "format", "phase", "role", "balls", "runs", "wickets", "dots", "ones", "twos", "threes",
    "fours", "sixes", "wide_balls", "noball_balls", "dismissal_rate", "dot_pct", "single_pct",
    "four_pct", "six_pct", "wide_rate", "noball_rate", "strike_rate", "economy",
])
