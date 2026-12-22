"""The comparisons people are likely to look for: the biggest names of each kind against
each other, and the longest batter v bowler contests. These get a place in the sitemap
and links across the site; any other pair still works, it just isn't put forward."""

import time
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from .db import get_conn

router = APIRouter(tags=["compare"])

# How many of each kind are paired with each other. n players make n(n-1)/2 pages, so
# these stay small: a new site is only crawled so fast.
TOP = {("male", "bat"): 36, ("male", "ar"): 14, ("male", "bowl"): 20,
       ("female", "bat"): 12, ("female", "ar"): 8, ("female", "bowl"): 8}
CONTESTS = 150          # batter v bowler, by balls between them
CACHE_SECONDS = 3600    # the data changes about weekly

# Prominence: matches, a Test counting three times a T20 and an ODI one and a half;
# and double for players active in the last two years of the data.
_PLAYERS = """
WITH scored AS (
    SELECT p.id, coalesce(p.full_name, p.name) AS name, p.gender,
           CASE p.role WHEN 'AR' THEN 'ar' WHEN 'BOWL' THEN 'bowl' ELSE 'bat' END AS kind,
           sum(f.matches * CASE WHEN f.format = 'Test' THEN 3 WHEN f.format IN ('ODI', 'W-ODI') THEN 1.5 ELSE 1 END)
             * CASE WHEN p.era_end >= (SELECT max(era_end) FROM players) - 1 THEN 2 ELSE 1 END AS score
    FROM players p JOIN player_format_stats f ON f.player_id = p.id AND f.format NOT IN ('T20', 'W-T20')
    GROUP BY p.id
)
SELECT *, row_number() OVER (PARTITION BY gender, kind ORDER BY score DESC, id) AS rank FROM scored
"""
_CONTESTS = """
SELECT h.batter_id, coalesce(ba.full_name, ba.name) AS batter, h.bowler_id, coalesce(bo.full_name, bo.name) AS bowler,
       ba.gender
FROM (SELECT batter_id, bowler_id, sum(balls) AS balls FROM player_h2h
      WHERE format IN ('Test', 'ODI', 'T20', 'W-ODI', 'W-T20') GROUP BY 1, 2
      ORDER BY balls DESC, 1, 2 LIMIT %s) h
JOIN players ba ON ba.id = h.batter_id JOIN players bo ON bo.id = h.bowler_id
ORDER BY h.balls DESC, 1, 3
"""


class PairPlayer(BaseModel):
    id: str
    name: str


class Pair(BaseModel):
    gender: Literal["male", "female"]
    a: PairPlayer
    b: PairPlayer


_cache: tuple[float, list[Pair]] | None = None


def popular_pairs(conn) -> list[Pair]:
    """Most prominent first, each pair once."""
    global _cache
    if _cache and time.monotonic() - _cache[0] < CACHE_SECONDS:
        return _cache[1]
    groups: dict[tuple[str, str], list[dict]] = {}
    for r in conn.execute(f"SELECT * FROM ({_PLAYERS}) t WHERE rank <= %s ORDER BY rank", (max(TOP.values()),)):
        key = (r["gender"], r["kind"])
        if r["rank"] <= TOP[key]:
            groups.setdefault(key, []).append(r)
    ranked = [(x["score"] * y["score"], x, y)
              for g in groups.values() for i, x in enumerate(g) for y in g[i + 1:]]
    ranked.sort(key=lambda t: -t[0])
    found = [Pair(gender=x["gender"], a=PairPlayer(id=x["id"], name=x["name"]), b=PairPlayer(id=y["id"], name=y["name"]))
             for _, x, y in ranked]
    found += [Pair(gender=r["gender"], a=PairPlayer(id=r["batter_id"], name=r["batter"]), b=PairPlayer(id=r["bowler_id"], name=r["bowler"]))
              for r in conn.execute(_CONTESTS, (CONTESTS,))]
    seen: set[frozenset[str]] = set()
    pairs = []
    for p in found:
        key = frozenset((p.a.id, p.b.id))
        if key not in seen:
            seen.add(key)
            pairs.append(p)
    if pairs:                       # an empty answer mid-load isn't worth keeping
        _cache = (time.monotonic(), pairs)
    return pairs


@router.get("/compare/popular", response_model=list[Pair])
def popular(player: str | None = None, gender: Literal["male", "female"] | None = None,
            limit: int = 24, conn=Depends(get_conn)) -> list[Pair]:
    """Popular comparisons, or only those with one player, or on one side, in them."""
    pairs = popular_pairs(conn)
    if player:
        pairs = [p for p in pairs if player in (p.a.id, p.b.id)]
    if gender:
        pairs = [p for p in pairs if p.gender == gender]
    return pairs[:max(0, min(limit, 100))]
