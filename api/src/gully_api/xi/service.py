"""XI Builder: spin for an era and a nation (or IPL franchise), draft an XI under
role rules, play a seeded 5-match series against a fixed XI of greats.

Everything is deterministic from (format, seed, picks): the same inputs give the
same spins, the same candidate lists and the same series, which is what makes
shareable challenges and the daily challenge work.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import math
import random
import zlib
from collections import Counter
from dataclasses import dataclass
from datetime import date

from ..settings import settings
from ..sim import captaincy
from ..sim.awards import player_of_series, series_stats
from ..sim import BowlerNeeded, Profile, Team, attach_dismissals, attach_matchups, from_legend, from_phase_rows, load_env, simulate_match, simulate_test

FULL_MEMBERS = ["India", "Australia", "England", "South Africa", "New Zealand", "Pakistan",
                "Sri Lanka", "West Indies", "Bangladesh", "Zimbabwe", "Afghanistan", "Ireland"]

# Franchises renamed over the years are merged under today's name.
IPL_ALIASES = {
    "Delhi Daredevils": "Delhi Capitals",
    "Kings XI Punjab": "Punjab Kings",
    "Royal Challengers Bangalore": "Royal Challengers Bengaluru",
    "Rising Pune Supergiants": "Rising Pune Supergiant",
}
# Cricsheet labels some IPL seasons by the turn of the year.
IPL_SEASON_YEAR = {"2007/08": 2008, "2009/10": 2010, "2020/21": 2020}


@dataclass(frozen=True)
class FormatSpec:
    env: str              # simulator environment
    stats: str            # which phase stats rate the players (format family)
    eras: dict[str, tuple[int, int]]
    unit: str             # "nation" or "franchise"
    min_matches: int      # in the era, to be draftable
    wicket_value: int     # runs a wicket is worth in the candidate ordering


def _decades(*starts: int) -> dict[str, tuple[int, int]]:
    return {f"{s}s": (s, s + 9) for s in starts}


FORMATS: dict[str, FormatSpec] = {
    "Test": FormatSpec("Test", "Test", _decades(1970, 1980, 1990, 2000, 2010, 2020), "nation", 5, 25),
    "ODI": FormatSpec("ODI", "ODI", _decades(1980, 1990, 2000, 2010, 2020), "nation", 10, 25),
    "T20I": FormatSpec("T20I", "T20", _decades(2000, 2010, 2020), "nation", 8, 20),
    "IPL": FormatSpec("IPL", "T20", {"2008–12": (2008, 2012), "2013–17": (2013, 2017),
                                     "2018–22": (2018, 2022), "2023–26": (2023, 2026)}, "franchise", 10, 20),
}
# What the match engine can play: the XI Builder's formats, and women's T20Is in the Lab.
PLAYABLE = {**FORMATS, "W-T20I": FormatSpec("W-T20I", "W-T20", {}, "nation", 8, 20)}
LEGEND_ERA_END = 2000      # legends fill eras before Cricsheet's ball-by-ball coverage
MIN_CANDIDATES = 4         # an era/side combination must offer at least this many
LIST_SIZE = 15             # candidates shown per spin
SERIES_MATCHES = 5
MAX_OVERSEAS_IPL = 4
MAX_PER_SPIN = 4          # players you may take from one spin (eleven spins, eleven players)
OPENER_MIN_INNINGS = 5     # innings opened in the format...
OPENER_MIN_SHARE = 0.4     # ...and this share of their innings, to count as an opener
SPIN_TYPES = ("spin", "orthodox", "break", "unorthodox")   # legends' Wikipedia bowling types

# Batting positions. Each candidate carries the slots it may fill; the keeper must
# bat in the top six, so slot 6 is the keeper's unless one already bats higher.
SLOTS = [
    {"slot": 1, "label": "Opener", "short": "OPEN"},
    {"slot": 2, "label": "Opener", "short": "OPEN"},
    {"slot": 3, "label": "No. 3", "short": "TOP"},
    {"slot": 4, "label": "No. 4", "short": "MID"},
    {"slot": 5, "label": "No. 5", "short": "MID"},
    {"slot": 6, "label": "Keeper", "short": "WK"},
    {"slot": 7, "label": "All-rounder or spinner", "short": "AR/SPIN"},
    {"slot": 8, "label": "All-rounder or spinner", "short": "AR/SPIN"},
    {"slot": 9, "label": "Bowler", "short": "BOWL"},
    {"slot": 10, "label": "Bowler", "short": "BOWL"},
    {"slot": 11, "label": "Bowler", "short": "BOWL"},
]
KEEPER_SLOT = 6

# The Greats: a fresh all-time XI for every draw, from the format's best careers.
# Career minimums (matches, runs to count as a batter, wickets as a bowler), and
# the matches a career needs before its score stops being discounted.
GREATS_MIN = {"Test": (25, 2000, 100), "ODI": (50, 2500, 100), "T20I": (30, 900, 35), "IPL": (50, 1500, 50)}
GREATS_FULL = {"Test": 80, "ODI": 150, "T20I": 70, "IPL": 120}
# The side, in batting order: (bucket, how many, drawn from the top N of that bucket).
GREATS_SHAPE = [("open", 2, 6), ("bat", 3, 8), ("wk", 1, 4), ("ar", 1, 5), ("spin", 1, 5), ("pace", 3, 7)]


class DraftError(ValueError):
    """The submitted XI breaks a draft rule (message says which)."""


# ------------------------------------------------------------------ candidates

def _season_year(fmt: str, season: str) -> int:
    if fmt == "IPL" and season in IPL_SEASON_YEAR:
        return IPL_SEASON_YEAR[season]
    return int(season[:4])


def _units(conn, fmt: str) -> list[str]:
    if FORMATS[fmt].unit == "nation":
        return FULL_MEMBERS
    teams = [r["team"] for r in conn.execute(
        "SELECT DISTINCT team FROM player_teams WHERE format = 'IPL'").fetchall()]
    return sorted({IPL_ALIASES.get(t, t) for t in teams})


def candidates(conn, fmt: str, era: str, unit: str) -> list[dict]:
    """Draftable players for one spin, best first. Modern players from ball-by-ball
    season stats inside the era; for eras before 2001 (Tests/ODIs), legends."""
    spec = FORMATS[fmt]
    y0, y1 = spec.eras[era]
    out: list[dict] = []

    if y0 <= LEGEND_ERA_END and fmt in ("Test", "ODI"):
        for r in conn.execute(
            "SELECT * FROM legends WHERE format = %s AND country = %s "
            "AND format_start <= %s AND format_end >= %s", (fmt, unit, y1, y0)).fetchall():
            out.append({
                "id": r["id"], "person": r["cricsheet_id"] or r["id"], "name": r["name"], "kind": "legend",
                "role": r["role"], "country": r["country"], "matches": r["matches"], "runs": r["runs"],
                "bat_avg": r["bat_avg"], "bat_sr": r["bat_sr"], "wickets": r["wickets"],
                "bowl_avg": r["bowl_avg"], "bowl_econ": r["bowl_econ"],
                "years": f"{r['format_start']}–{r['format_end']}",
                "opener": bool(r["opener"]),
                "spinner": any(t in (r["bowling_type"] or "") for t in SPIN_TYPES),
            })

    if y1 > LEGEND_ERA_END:
        # Seasons inside the era, then the player's totals across them.
        if spec.unit == "franchise":
            names = [t for t in _all_ipl_names(conn) if IPL_ALIASES.get(t, t) == unit]
            pool = conn.execute(
                "SELECT DISTINCT player_id, season FROM player_teams WHERE format = 'IPL' AND team = ANY(%s)",
                (names,)).fetchall()
        else:
            pool = conn.execute(
                "SELECT s.player_id, s.season FROM player_season_stats s JOIN players p ON p.id = s.player_id "
                "WHERE s.format = %s AND p.country = %s", (fmt, unit)).fetchall()
        keep = {(r["player_id"], r["season"]) for r in pool if y0 <= _season_year(fmt, r["season"]) <= y1}
        if keep:
            rows = conn.execute(
                """SELECT s.player_id, s.season, s.matches, s.bat_innings, s.not_outs, s.runs, s.balls_faced,
                          s.wickets, s.balls_bowled, s.runs_conceded,
                          p.name, p.full_name, p.role, p.country, p.era_start, p.era_end, p.bowling_style,
                          coalesce(o.opened, 0) AS opened, coalesce(o.innings, 0) AS innings
                   FROM player_season_stats s JOIN players p ON p.id = s.player_id
                   LEFT JOIN player_opening o ON o.player_id = s.player_id AND o.format = s.format
                   WHERE s.format = %s AND s.player_id = ANY(%s)""",
                (fmt, list({k[0] for k in keep}))).fetchall()
            agg: dict[str, dict] = {}
            for r in rows:
                if (r["player_id"], r["season"]) not in keep:
                    continue
                a = agg.setdefault(r["player_id"], {**r, "matches": 0, "bat_innings": 0, "not_outs": 0, "runs": 0,
                                                    "balls_faced": 0, "wickets": 0, "balls_bowled": 0,
                                                    "runs_conceded": 0, "y0": 9999, "y1": 0})
                for k in ("matches", "bat_innings", "not_outs", "runs", "balls_faced", "wickets",
                          "balls_bowled", "runs_conceded"):
                    a[k] += r[k]
                yr = _season_year(fmt, r["season"])
                a["y0"], a["y1"] = min(a["y0"], yr), max(a["y1"], yr)
            for pid, a in agg.items():
                if a["matches"] < spec.min_matches:
                    continue
                outs = a["bat_innings"] - a["not_outs"]
                out.append({
                    "id": pid, "person": pid, "name": a["full_name"] or a["name"], "kind": "modern",
                    "role": a["role"], "country": a["country"], "matches": a["matches"], "runs": a["runs"],
                    "bat_avg": round(a["runs"] / outs, 2) if outs else None,
                    "bat_sr": round(100 * a["runs"] / a["balls_faced"], 2) if a["balls_faced"] else None,
                    "wickets": a["wickets"],
                    "bowl_avg": round(a["runs_conceded"] / a["wickets"], 2) if a["wickets"] else None,
                    "bowl_econ": round(6 * a["runs_conceded"] / a["balls_bowled"], 2) if a["balls_bowled"] else None,
                    "years": f"{a['y0']}–{a['y1']}" if a["y0"] != a["y1"] else str(a["y0"]),
                    "opener": a["opened"] >= OPENER_MIN_INNINGS and a["opened"] >= OPENER_MIN_SHARE * a["innings"],
                    "spinner": a["bowling_style"] == "spin",
                })

    for c in out:
        # Captaincy record in this format (legends by their legend id, else their Cricsheet id).
        c["captaincy"] = captaincy.summary(c["id"], fmt) or captaincy.summary(c["person"], fmt)
        c["value"] = (c["runs"] or 0) + spec.wicket_value * (c["wickets"] or 0)
        c["spinner"] = c["spinner"] and c["role"] in ("BOWL", "AR")
        c["slots"] = eligible_slots(c)
    # One entry per person (a legend who is also in Cricsheet appears once).
    best: dict[str, dict] = {}
    for c in sorted(out, key=lambda c: -c["value"]):
        best.setdefault(c["person"], c)
    return list(best.values())[:LIST_SIZE]


def eligible_slots(c: dict) -> list[int]:
    """Batting positions a player may take: openers at 1-2 (and wherever their role
    allows); batters, keepers and all-rounders 3-6; all-rounders and spinners 7-8;
    bowlers and all-rounders 9-11. Slot 6 is also subject to the keeper rule."""
    role = c["role"]
    out = [1, 2] if c.get("opener") else []
    if role in ("BAT", "WK", "AR"):
        out += [3, 4, 5, 6]
    if role == "AR" or (role == "BOWL" and c.get("spinner")):
        out += [7, 8]
    if role in ("BOWL", "AR"):
        out += [9, 10, 11]
    return out


def _all_ipl_names(conn) -> list[str]:
    return [r["team"] for r in conn.execute(
        "SELECT DISTINCT team FROM player_teams WHERE format = 'IPL'").fetchall()]


_POOL_CACHE: dict[str, list[tuple[str, str]]] = {}


def viable_combos(conn, fmt: str) -> list[tuple[str, str]]:
    """Era/side combinations with enough draftable players (cached per process)."""
    if fmt not in _POOL_CACHE:
        combos = []
        for era in FORMATS[fmt].eras:
            for unit in _units(conn, fmt):
                if len(candidates(conn, fmt, era, unit)) >= MIN_CANDIDATES:
                    combos.append((era, unit))
        _POOL_CACHE[fmt] = combos
    return _POOL_CACHE[fmt]


# ------------------------------------------------------------------ spins

def _rng(*parts) -> random.Random:
    """Spin RNG keyed with a server secret: the seed in a share link names a draw,
    but without the secret nobody can work out its spins from the (open) code."""
    key = settings.xi_secret.encode()
    digest = hmac.new(key, ":".join(map(str, parts)).encode(), hashlib.sha256).digest()
    return random.Random(int.from_bytes(digest, "big"))


def _fills(c: dict) -> set[int]:
    """Slots a candidate can fill with the keeper at 6 (the strict reading)."""
    s = set(c["slots"])
    return s if c["role"] == "WK" else s - {KEEPER_SLOT}


def _feasible(lists: list[list[dict]]) -> bool:
    """Can all eleven slots be filled, one player per spin? Bipartite matching of
    spins to slots, with the keeper at 6 so the keeper rule holds as well."""
    options = [set().union(*(_fills(c) for c in cands)) for cands in lists]
    spin_in: dict[int, int] = {}          # slot -> spin

    def place(i: int, seen: set[int]) -> bool:
        for slot in sorted(options[i]):
            if slot not in seen:
                seen.add(slot)
                if slot not in spin_in or place(spin_in[slot], seen):
                    spin_in[slot] = i
                    return True
        return False

    return all(place(i, set()) for i in range(len(lists)))


_SPIN_CACHE: dict[tuple[str, int], list[dict]] = {}
SPIN_CACHE_SIZE = 512


def spins(conn, fmt: str, seed: int) -> list[dict]:
    """Eleven seeded spins, each an (era, side) with its candidate list (cached:
    every pick and move in a draft re-checks against them)."""
    key = (fmt, seed)
    if key not in _SPIN_CACHE:
        if len(_SPIN_CACHE) >= SPIN_CACHE_SIZE:
            _SPIN_CACHE.pop(next(iter(_SPIN_CACHE)))
        _SPIN_CACHE[key] = _draw(conn, fmt, seed)
    return _SPIN_CACHE[key]


def _draw(conn, fmt: str, seed: int) -> list[dict]:
    """Re-draws deterministically until every batting slot can be filled."""
    if fmt not in FORMATS:
        raise DraftError(f"Unknown format {fmt!r}")
    combos = viable_combos(conn, fmt)
    taken = {g["person"] for g in greats(conn, fmt, seed)}
    for attempt in range(50):
        rng = _rng(fmt, seed, attempt)
        picks = [rng.choice(combos) for _ in range(11)]
        # Anyone playing for the Greats stays on the list, marked, but can't be picked.
        lists = [[{**c, "greats": c["person"] in taken} for c in candidates(conn, fmt, era, unit)]
                 for era, unit in picks]
        if _feasible([[c for c in cands if not c["greats"]] for cands in lists]):
            return [{"spin": i + 1, "era": era, "side": unit, "candidates": c}
                    for i, ((era, unit), c) in enumerate(zip(picks, lists))]
    raise RuntimeError("no feasible spin set found")  # practically unreachable


# ------------------------------------------------------------------ the Greats

def greats_name(fmt: str) -> str:
    return f"{fmt} Greats"


_GREATS_POOL: dict[str, list[dict]] = {}


def greats_pool(conn, fmt: str) -> list[dict]:
    """Every career good enough for the Greats in a format, scored (cached per process).

    Batting: average (T20: average x strike rate / 100). Bowling: 100 / average in
    Tests, 1000 / (average x economy) otherwise. Both discounted for short careers
    (square root of the share of a full career). All-rounders: the two added, each
    against the tenth-best specialist. Tests and ODIs include the pre-2001 legends;
    nation formats only the full members the spins draw from."""
    if fmt in _GREATS_POOL:
        return _GREATS_POOL[fmt]
    spec, (m_min, r_min, w_min) = FORMATS[fmt], GREATS_MIN[fmt]
    rows: dict[str, dict] = {}
    for r in conn.execute(
            """SELECT f.*, p.name, p.full_name, p.role, p.country, p.bowling_style,
                      coalesce(o.opened, 0) AS opened, coalesce(o.innings, 0) AS opened_of
               FROM player_format_stats f JOIN players p ON p.id = f.player_id
               LEFT JOIN player_opening o ON o.player_id = f.player_id AND o.format = f.format
               WHERE f.format = %s AND f.matches >= %s""", (fmt, m_min)).fetchall():
        rows[r["player_id"]] = {
            "id": r["player_id"], "person": r["player_id"], "name": r["full_name"] or r["name"], "kind": "modern",
            "role": r["role"], "country": r["country"], "matches": r["matches"], "runs": r["runs"],
            "bat_avg": r["bat_avg"], "bat_sr": r["bat_sr"], "wickets": r["wickets"], "bowl_avg": r["bowl_avg"],
            "bowl_econ": r["bowl_econ"],
            "opener": r["opened"] >= OPENER_MIN_INNINGS and r["opened"] >= OPENER_MIN_SHARE * r["opened_of"],
            "spinner": r["bowling_style"] == "spin"}
    if fmt in ("Test", "ODI"):
        for r in conn.execute("SELECT * FROM legends WHERE format = %s AND matches >= %s", (fmt, m_min)).fetchall():
            person = r["cricsheet_id"] or r["id"]
            rows[person] = {      # a legend's full career replaces their partial Cricsheet one
                "id": r["id"], "person": person, "name": r["name"], "kind": "legend", "role": r["role"],
                "country": r["country"], "matches": r["matches"], "runs": r["runs"], "bat_avg": r["bat_avg"],
                "bat_sr": r["bat_sr"], "wickets": r["wickets"], "bowl_avg": r["bowl_avg"],
                "bowl_econ": r["bowl_econ"], "opener": bool(r["opener"]),
                "spinner": any(t in (r["bowling_type"] or "") for t in SPIN_TYPES)}
    out = list(rows.values())
    if spec.unit == "nation":     # a missing country is a data gap (e.g. Afghanistan), not an associate
        out = [c for c in out if c["country"] in FULL_MEMBERS or c["country"] is None]
    t20 = spec.stats == "T20"
    for c in out:
        damp = math.sqrt(min(1.0, c["matches"] / GREATS_FULL[fmt]))
        c["bat_score"] = ((c["bat_avg"] * (c["bat_sr"] or 0) / 100 if t20 else c["bat_avg"]) * damp
                          if (c["runs"] or 0) >= r_min and c["bat_avg"] else None)
        c["bowl_score"] = ((100 / c["bowl_avg"] if fmt == "Test" else 1000 / (c["bowl_avg"] * (c["bowl_econ"] or 6)))
                           * damp if (c["wickets"] or 0) >= w_min and c["bowl_avg"] else None)
        c["spinner"] = c["spinner"] and c["role"] in ("BOWL", "AR")
        c["slots"] = eligible_slots(c)
        c["captaincy"] = captaincy.summary(c["id"], fmt) or captaincy.summary(c["person"], fmt)

    def tenth(key: str, roles: tuple) -> float:
        xs = sorted((c[key] for c in out if c[key] and c["role"] in roles), reverse=True)
        return xs[min(9, len(xs) - 1)] if xs else 1.0

    bat_ref, bowl_ref = tenth("bat_score", ("BAT", "WK")), tenth("bowl_score", ("BOWL",))
    for c in out:
        c["ar_score"] = (c["bat_score"] / bat_ref + c["bowl_score"] / bowl_ref
                         if c["role"] == "AR" and c["bat_score"] and c["bowl_score"] else None)
    _GREATS_POOL[fmt] = out
    return out


_GREATS_BUCKETS = {
    "open": ("bat_score", lambda c: c["opener"] and c["role"] in ("BAT", "WK")),
    "bat": ("bat_score", lambda c: c["role"] == "BAT"),
    "wk": ("bat_score", lambda c: c["role"] == "WK"),
    "ar": ("ar_score", lambda c: True),
    "spin": ("bowl_score", lambda c: c["spinner"]),
    "pace": ("bowl_score", lambda c: c["role"] == "BOWL" and not c["spinner"]),
}
_GREATS_CACHE: dict[tuple[str, int], list[dict]] = {}


def greats(conn, fmt: str, seed: int) -> list[dict]:
    """The Greats for one draw, in batting order (each row has its ``slot``): two
    openers, three batters, a keeper at 6, an all-rounder at 7, a spinner at 8 and
    three quicks, each drawn at random from the very best in their bucket. Seeded
    by the draw, so everyone with the same spins faces the same side."""
    key = (fmt, seed)
    if key not in _GREATS_CACHE:
        if len(_GREATS_CACHE) >= SPIN_CACHE_SIZE:
            _GREATS_CACHE.pop(next(iter(_GREATS_CACHE)))
        pool = greats_pool(conn, fmt)
        rng = _rng(fmt, seed, "greats")
        side: list[dict] = []
        overseas = lambda c: bool(c.get("country")) and c["country"] != "India"  # noqa: E731
        for bucket, n, top in GREATS_SHAPE:
            score, ok = _GREATS_BUCKETS[bucket]
            for _ in range(n):            # one at a time, so each draw respects the ones before
                taken = {c["person"] for c in side}
                full = fmt == "IPL" and sum(map(overseas, side)) >= MAX_OVERSEAS_IPL
                ranked = sorted((c for c in pool if c[score] is not None and ok(c) and c["person"] not in taken
                                 and not (full and overseas(c))), key=lambda c: -c[score])
                side.append(rng.choice(ranked[:top]))
        _GREATS_CACHE[key] = [{**c, "slot": i + 1} for i, c in enumerate(side)]
    return _GREATS_CACHE[key]


def daily_seed(fmt: str, day: date) -> int:
    return zlib.crc32(f"daily:{fmt}:{day.isoformat()}".encode())


# ------------------------------------------------------------------ the XI

def default_spins(n: int = 11) -> list[int]:
    """Spin numbers for picks saved before several picks per spin: one from each, in order."""
    return list(range(1, n + 1))


def validate(conn, fmt: str, seed: int, picks: list[str], slots: list[int],
             spin_of: list[int] | None = None) -> list[dict]:
    """Check a draft against its spins. ``slots`` gives each pick's batting position
    and ``spin_of`` the spin (1-11) it came from (default: one from each spin, in
    order). Returns the rows in batting order."""
    spin_of = spin_of or default_spins(len(picks))
    if len(picks) != 11 or len(slots) != 11 or len(spin_of) != 11:
        raise DraftError("Pick exactly 11 players.")
    if sorted(slots) != list(range(1, 12)):
        raise DraftError("Each batting position from 1 to 11 must be filled once.")
    if any(not 1 <= n <= 11 for n in spin_of):
        raise DraftError("Every pick has to come from one of the eleven spins.")
    if max(Counter(spin_of).values()) > MAX_PER_SPIN:
        raise DraftError(f"At most {MAX_PER_SPIN} players from one spin.")
    drawn = spins(conn, fmt, seed)
    rows = []
    for n, pid, slot in zip(spin_of, picks, slots):
        spin = drawn[n - 1]
        match = next((c for c in spin["candidates"] if c["id"] == pid), None)
        if match is None:
            raise DraftError(f"Spin {spin['spin']}: {pid} isn't on the {spin['era']} {spin['side']} list.")
        if match.get("greats"):
            raise DraftError(f"{match['name']} plays for the Greats.")
        if slot not in match["slots"]:
            raise DraftError(f"{match['name']} can't bat at {slot} ({SLOTS[slot - 1]['label'].lower()}).")
        rows.append({**match, "slot": slot})
    rows.sort(key=lambda r: r["slot"])
    check_rules(fmt, rows)
    return rows


def check_rules(fmt: str, rows: list[dict]) -> None:
    people = [r["person"] for r in rows]
    if len(set(people)) != len(people):
        raise DraftError("The same player can't be picked twice.")
    if not any(r["role"] == "WK" for r in rows):
        raise DraftError("Your XI needs a wicketkeeper.")
    if all("slot" in r for r in rows) and not any(
            r["role"] == "WK" and r["slot"] <= KEEPER_SLOT for r in rows):
        raise DraftError("Your keeper has to bat in the top six.")
    if sum(r["role"] in ("BOWL", "AR") for r in rows) < 5:
        raise DraftError("Your XI needs at least five bowling options (bowlers or all-rounders).")
    if fmt == "IPL":
        overseas = sum(1 for r in rows if r.get("country") and r["country"] != "India")
        if overseas > MAX_OVERSEAS_IPL:
            raise DraftError(f"IPL sides can field at most {MAX_OVERSEAS_IPL} overseas players.")


FAMILY_FORMATS = {"T20": ["T20", "IPL", "T20I"], "ODI": ["ODI"], "Test": ["Test"]}


def _dismissal_rows(conn, family: str, ids: list[str]) -> tuple[dict, dict]:
    """How each player gets out, and how they take wickets, in the format family.
    player_wicket_kinds is newer than the rest of the player data: a database
    loaded before it existed gives bowlers their format's mix instead."""
    formats = FAMILY_FORMATS.get(family, [family])
    outs: dict[str, list] = {}
    takes: dict[str, list] = {}
    for r in conn.execute("SELECT player_id, kind, n FROM player_dismissals "
                          "WHERE format = ANY(%s) AND player_id = ANY(%s)", (formats, ids)).fetchall():
        outs.setdefault(r["player_id"], []).append(r)
    if conn.execute("SELECT to_regclass('player_wicket_kinds') AS t").fetchone()["t"]:
        for r in conn.execute("SELECT player_id, kind, n FROM player_wicket_kinds "
                              "WHERE format = ANY(%s) AND player_id = ANY(%s)", (formats, ids)).fetchall():
            takes.setdefault(r["player_id"], []).append(r)
    return outs, takes


def profiles(conn, fmt: str, ids: list[str], recent: bool = False) -> dict[str, Profile]:
    """Simulator profiles: career phase stats for modern players (league-adjusted),
    career figures for legends. ``recent``: rate on current form instead
    (player_phase_form: the last few seasons weighted toward the latest, this year
    included), for today's squads (auction seasons). Ball-level checks on IPL
    2024-26 (scripts/rating_check.py) track batters' strike rates far better with
    recent form than with the whole career. The XI Builder keeps career ratings:
    it drafts players by era, and form would fade a 2010 great toward average."""
    spec = PLAYABLE[fmt]
    env = load_env(spec.env)
    out: dict[str, Profile] = {}
    legend_ids = [i for i in ids if i.startswith("L-")]
    modern_ids = [i for i in ids if not i.startswith("L-")]
    if legend_ids:
        for r in conn.execute("SELECT * FROM legends WHERE format = %s AND id = ANY(%s)",
                              (fmt if fmt in ("Test", "ODI") else "ODI", legend_ids)).fetchall():
            out[r["id"]] = from_legend(r, env)
    if modern_ids:
        players = {r["id"]: r for r in conn.execute(
            "SELECT id, coalesce(full_name, name) AS name, role, batting_hand, bowling_style, bowling_type "
            "FROM players WHERE id = ANY(%s)",
            (modern_ids,)).fetchall()}
        rows: dict[str, list] = {i: [] for i in modern_ids}
        table = "player_phase_form" if recent else "player_phase_stats"
        for r in conn.execute(f"SELECT * FROM {table} WHERE format = %s AND player_id = ANY(%s)",
                              (spec.stats, modern_ids)).fetchall():
            rows[r["player_id"]].append(r)
        # Phase stats cover the format family (all T20s for the IPL); a part-timer's
        # wickets come from this format alone.
        wickets = {r["player_id"]: r["wickets"] for r in conn.execute(
            "SELECT player_id, wickets FROM player_format_stats WHERE format = %s AND player_id = ANY(%s)",
            (fmt, modern_ids)).fetchall()}
        matchups: dict[str, list] = {i: [] for i in modern_ids}
        for r in conn.execute("SELECT * FROM player_matchups WHERE fam = %s AND player_id = ANY(%s)",
                              (spec.stats, modern_ids)).fetchall():
            matchups[r["player_id"]].append(r)
        outs, takes = _dismissal_rows(conn, spec.stats, modern_ids)
        for pid, p in players.items():
            out[pid] = attach_matchups(from_phase_rows(p, rows[pid], env), p, matchups[pid])
            attach_dismissals(out[pid], outs.get(pid, []), takes.get(pid, []))
            out[pid].wickets = wickets.get(pid) or 0
    missing = set(ids) - set(out)
    if missing:
        raise DraftError(f"Unknown players: {sorted(missing)}")
    return out


def world_xi(conn, fmt: str, seed: int) -> Team:
    """The Greats for a draw as a Team, led by their best captaincy record."""
    side = greats(conn, fmt, seed)
    ids = [c["id"] for c in side]
    prof = profiles(conn, fmt, ids)
    keeper = next(c["id"] for c in side if c["role"] == "WK")
    cap = captaincy.best(ids, fmt)
    return Team(greats_name(fmt), [prof[i] for i in ids], keeper=keeper,
                captain=cap, captaincy=captaincy.rating(cap, fmt) if cap else 0.0)


# Formats where you can captain the series yourself, choosing the bowler for every over.
CAPTAIN_FORMATS = ("T20I", "IPL")


def challenge_slug(fmt: str, seed: int, picks: list[str], slots: list[int], captain: str | None = None,
                   bowling: dict | None = None, spin_of: list[int] | None = None) -> str:
    key = f"{fmt}:{seed}:{','.join(picks)}:{','.join(map(str, slots))}"
    if spin_of and spin_of != default_spins(len(picks)):
        key += ":s=" + ",".join(map(str, spin_of))   # one-per-spin drafts keep their old slugs
    if captain:
        key += f":c={captain}"        # same XI, different captain: a different challenge
    if bowling:                       # your own bowling changes: a series of your own
        key += ":b=" + json.dumps(bowling, sort_keys=True)
    return hashlib.blake2b(key.encode(), digest_size=6).hexdigest()


def _sides(conn, fmt: str, seed: int, picks: list[str], slots: list[int], name: str,
           captain: str | None, spin_of: list[int] | None = None) -> tuple[list[dict], Team, Team, str]:
    """The validated XI (batting order), your Team, the Greats and the captain's id."""
    ordered = validate(conn, fmt, seed, picks, slots, spin_of)
    prof = profiles(conn, fmt, [r["id"] for r in ordered])
    keeper = next(r["id"] for r in ordered if r["role"] == "WK")
    if captain not in picks:
        captain = captaincy.best(picks, fmt) or ordered[0]["id"]
    mine = Team(name, [prof[r["id"]] for r in ordered], keeper=keeper,
                captain=captain, captaincy=captaincy.rating(captain, fmt))
    return ordered, mine, world_xi(conn, fmt, seed), captain


def _match_seed(fmt: str, seed: int, i: int) -> int:
    return zlib.crc32(f"xi:{fmt}:{seed}:{i}".encode())


def _captained(mine: Team, choices: dict | None) -> dict:
    """simulate_match arguments for one match you captain (choices for that match)."""
    choices = dict(choices or {})
    rest = choices.pop("rest", None) == "auto"
    return {"captain": mine.name, "bowling": choices, "fill_auto": rest}


def play_series(conn, fmt: str, seed: int, picks: list[str], slots: list[int],
                name: str = "Your XI", captain: str | None = None, bowling: dict | None = None,
                spin_of: list[int] | None = None) -> dict:
    """Validate, then play five seeded matches against the Greats, batting in the
    chosen order, led by ``captain`` (one of the XI; default: the best-rated
    captain in it). ``bowling``: your own bowling changes per match when you
    captained it over by over (see live_match); any over left without one goes to
    the engine. Returns a summary plus the full match records."""
    ordered, mine, them, captain = _sides(conn, fmt, seed, picks, slots, name, captain, spin_of)
    env = load_env(FORMATS[fmt].env)
    sim = simulate_test if env.is_test else simulate_match

    matches, tally = [], {"won": 0, "lost": 0, "drawn": 0, "tied": 0}
    for i in range(SERIES_MATCHES):
        extra = {}
        if bowling and not env.is_test:
            extra = {**_captained(mine, bowling.get(str(i + 1))), "fill_auto": True}
        m = sim(mine, them, env, _match_seed(fmt, seed, i), **extra)
        if m.result == "draw":
            tally["drawn"] += 1
        elif m.winner is None:
            tally["tied"] += 1
        elif m.winner == mine.name:
            tally["won"] += 1
        else:
            tally["lost"] += 1
        matches.append(m)

    w, l = tally["won"], tally["lost"]
    verdict = ("Series won" if w > l else "Series lost" if l > w else "Series drawn") + f" {w}–{l}"
    def lead(team: Team) -> dict:
        p = next(x for x in team.players if x.id == team.captain) if team.captain else None
        return {"id": team.captain, "name": p.name if p else None, "rating": team.captaincy,
                "record": captaincy.summary(team.captain, fmt) if team.captain else None}

    full = [m.to_dict() for m in matches]
    return {
        "slug": challenge_slug(fmt, seed, picks, slots, captain, bowling, spin_of),
        "format": fmt, "seed": seed, "picks": picks, "slots": slots,
        "spin_of": spin_of or default_spins(len(picks)), "opponent": them.name,
        "captains": {"mine": lead(mine), "them": lead(them)},
        "xi": [{**r, "order": r["slot"]} for r in ordered],
        "result": {**tally, "verdict": verdict,
                   "player_of_series": player_of_series(full, env.is_test),
                   "stats": series_stats(full)},
        "matches": [_summary(d, i + 1) for i, d in enumerate(full)],
        "_full": full,
    }


class LiveError(Exception):
    """A request to captain a match that can't be played yet (or at all)."""


def live_match(conn, fmt: str, seed: int, picks: list[str], slots: list[int], captain: str | None,
               bowling: dict | None, n: int, name: str = "Your XI", spin_of: list[int] | None = None) -> dict:
    """Match ``n`` of a series you captain over by over, as far as your choices go.

    Earlier matches must be finished. Returns {"n", "status", "match", ...}:
    status "bowl" (``match`` is the match so far; ``key`` is the over to choose
    for, ``options`` who may bowl it, ``suggested`` the engine's own pick) or
    "done" (``match`` complete). ``series``: results of the matches before ``n``."""
    if fmt not in CAPTAIN_FORMATS:
        raise LiveError(f"Choosing your bowlers is for T20 series ({', '.join(CAPTAIN_FORMATS)}).")
    if not 1 <= n <= SERIES_MATCHES:
        raise LiveError(f"A series has {SERIES_MATCHES} matches.")
    _, mine, them, _ = _sides(conn, fmt, seed, picks, slots, name, captain, spin_of)
    env = load_env(FORMATS[fmt].env)
    bowling = bowling or {}
    series = []
    for i in range(n):
        try:
            m = simulate_match(mine, them, env, _match_seed(fmt, seed, i), **_captained(mine, bowling.get(str(i + 1))))
        except BowlerNeeded as e:
            if i + 1 < n:
                raise LiveError(f"Finish match {i + 1} first.") from None
            return {"n": n, "status": "bowl", "match": e.partial, "key": e.key, "over": e.over + 1,
                    "innings": e.innings_no, "options": e.options, "suggested": e.suggested, "series": series}
        d = m.to_dict()
        if i + 1 < n:
            series.append(_summary(d, i + 1))
        else:
            return {"n": n, "status": "done", "match": d, "series": series}
    raise AssertionError("unreachable")


def run_difference(matches: list[dict], mine: str = "Your XI") -> int:
    """Runs scored minus runs conceded over a series (match summaries), the
    leaderboard's tiebreak after points."""
    return sum(s["runs"] if s["team"] == mine else -s["runs"] for m in matches for s in m["scores"])


def _summary(d: dict, n: int) -> dict:
    top = max((b for inn in d["innings"] for b in inn["batting_card"]), key=lambda b: b["runs"])
    best = max((b for inn in d["innings"] for b in inn["bowling_card"]),
               key=lambda b: (b["wickets"], -b["runs"]))
    return {
        "match": n, "winner": d["winner"], "result": d["result"], "margin": d["margin"],
        "scores": [{"team": i["batting"], "runs": i["runs"], "wickets": i["wickets"], "overs": i["overs"],
                    "declared": i.get("declared", False)} for i in d["innings"]],
        "top_scorer": {"name": top["name"], "runs": top["runs"], "balls": top["balls"]},
        "best_bowler": {"name": best["name"], "wickets": best["wickets"], "runs": best["runs"]},
        "player_of_match": d["player_of_match"],
    }
