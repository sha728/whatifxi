"""Batter v bowler: every ball one player faced from another, per format.

From player_h2h (built by the pipeline): pairs with at least six balls between them.
'T20' is all T20 cricket, so an IPL or T20I meeting is also counted there. Runs are
off the bat; outs are dismissals credited to the bowler (a run out isn't)."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from .db import get_conn
from .players import Format, format_or_main

router = APIRouter(tags=["head to head"])

RIVALS = 8                 # per list on a player page
RIVAL_MIN_BALLS = 24       # a rival needs this many balls to make the lists


class Meeting(BaseModel):
    batter_id: str
    batter: str
    bowler_id: str
    bowler: str
    format: str
    matches: int
    balls: int
    runs: int
    outs: int
    dots: int
    fours: int
    sixes: int
    first_year: int | None
    last_year: int | None
    average: float | None       # runs per dismissal
    strike_rate: float | None
    dot_pct: float


class HeadToHead(BaseModel):
    format: str
    # a batting against b's bowling, and b batting against a's; null if they never met
    a_bats: Meeting | None
    b_bats: Meeting | None


class Rivals(BaseModel):
    format: str
    # as a batter: the bowlers who got them out most, and the ones they scored most off
    nemeses: list[Meeting]
    feasted_on: list[Meeting]
    # as a bowler: the batters they dismissed most, and the ones who scored most off them
    bunnies: list[Meeting]
    punished_by: list[Meeting]


SELECT = """SELECT h.*, coalesce(ba.full_name, ba.name) AS batter, coalesce(bo.full_name, bo.name) AS bowler
            FROM player_h2h h JOIN players ba ON ba.id = h.batter_id JOIN players bo ON bo.id = h.bowler_id"""


def meeting(r: dict) -> Meeting:
    return Meeting(**r, average=round(r["runs"] / r["outs"], 2) if r["outs"] else None,
                   strike_rate=round(100 * r["runs"] / r["balls"], 1) if r["balls"] else None,
                   dot_pct=round(100 * r["dots"] / r["balls"], 1) if r["balls"] else 0.0)


def head_to_head(conn, a: str, b: str, fmt: str) -> HeadToHead:
    rows = conn.execute(f"{SELECT} WHERE h.format = %s AND ((h.batter_id = %s AND h.bowler_id = %s) "
                        "OR (h.batter_id = %s AND h.bowler_id = %s))", (fmt, a, b, b, a)).fetchall()
    by = {r["batter_id"]: meeting(r) for r in rows}
    return HeadToHead(format=fmt, a_bats=by.get(a), b_bats=by.get(b))


@router.get("/h2h", response_model=HeadToHead)
def get_head_to_head(a: str, b: str, format: Format, conn=Depends(get_conn)) -> HeadToHead:
    """Two players against each other in one format, both ways round."""
    for pid in (a, b):
        if conn.execute("SELECT 1 FROM players WHERE id = %s", (pid,)).fetchone() is None:
            raise HTTPException(404, f"Player not found: {pid}")
    return head_to_head(conn, a, b, format)


@router.get("/players/{player_id}/rivals", response_model=Rivals)
def get_rivals(player_id: str, format: Format | Literal["main"], conn=Depends(get_conn),
               limit: Annotated[int, Query(ge=1, le=20)] = RIVALS) -> Rivals:
    """A player's toughest and easiest opponents in one format (24+ balls); ``main``
    means their main format."""
    if conn.execute("SELECT 1 FROM players WHERE id = %s", (player_id,)).fetchone() is None:
        raise HTTPException(404, "Player not found")
    format = format_or_main(conn, player_id, format)

    def top(side: Literal["batter_id", "bowler_id"], order: str) -> list[Meeting]:
        return [meeting(r) for r in conn.execute(
            f"{SELECT} WHERE h.{side} = %s AND h.format = %s AND h.balls >= %s ORDER BY {order} LIMIT %s",
            (player_id, format, RIVAL_MIN_BALLS, limit)).fetchall()]

    return Rivals(
        format=format,
        nemeses=[m for m in top("batter_id", "h.outs DESC, h.runs::float / h.balls ASC") if m.outs],
        feasted_on=top("batter_id", "h.runs DESC"),
        bunnies=[m for m in top("bowler_id", "h.outs DESC, h.runs::float / h.balls ASC") if m.outs],
        punished_by=top("bowler_id", "h.runs DESC"),
    )
