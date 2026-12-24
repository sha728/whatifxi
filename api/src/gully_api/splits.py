"""A player's career split four ways, and where they rank, for one format.

Splits come from player_splits (built by the pipeline, career only):
  innings     limited overs: 'set' (their side batted first) or 'chase'; Tests: '1'-'4'
  position    batting order, '1'-'11'
  result      'won', 'lost' or 'drawn'
  opposition  the other team
Batting outs end an innings (run outs count); wickets are those credited to the bowler.

Ranks reuse the Compare page's percentiles: the player's career numbers against every
qualified player in the format.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from . import compare as cmp
from .db import get_conn
from .players import Format, format_or_main

router = APIRouter(tags=["players"])

SplitKind = Literal["innings", "position", "result", "opposition"]
KINDS: tuple[SplitKind, ...] = ("innings", "position", "result", "opposition")


class SplitRow(BaseModel):
    value: str
    # batting
    bat_matches: int
    bat_innings: int
    runs: int
    balls_faced: int
    outs: int
    bat_avg: float | None
    bat_sr: float | None
    bat_dot_pct: float | None
    boundary_pct: float | None
    fours: int
    sixes: int
    # bowling
    bowl_matches: int
    bowl_innings: int
    balls_bowled: int
    runs_conceded: int
    wickets: int
    bowl_econ: float | None
    bowl_avg: float | None
    bowl_sr: float | None
    bowl_dot_pct: float | None


class Splits(BaseModel):
    player_id: str
    format: str
    innings: list[SplitRow]
    position: list[SplitRow]
    result: list[SplitRow]
    opposition: list[SplitRow]


def _rate(n: float, d: float, k: float = 1.0) -> float | None:
    return round(k * n / d, 2) if d else None


def _row(r: dict) -> SplitRow:
    return SplitRow(
        **{k: r[k] for k in ("value", "bat_matches", "bat_innings", "runs", "balls_faced", "outs", "fours",
                             "sixes", "bowl_matches", "bowl_innings", "balls_bowled", "runs_conceded", "wickets")},
        bat_avg=_rate(r["runs"], r["outs"]),
        bat_sr=_rate(r["runs"], r["balls_faced"], 100),
        bat_dot_pct=_rate(r["bat_dots"], r["balls_faced"], 100),
        boundary_pct=_rate(r["fours"] + r["sixes"], r["balls_faced"], 100),
        bowl_econ=_rate(r["runs_conceded"], r["balls_bowled"], 6),
        bowl_avg=_rate(r["runs_conceded"], r["wickets"]),
        bowl_sr=_rate(r["balls_bowled"], r["wickets"]),
        bowl_dot_pct=_rate(r["bowl_dots"], r["balls_bowled"], 100),
    )


def _order(kind: str, rows: list[SplitRow]) -> list[SplitRow]:
    if kind == "innings":
        rank = {"set": 0, "chase": 1}
        return sorted(rows, key=lambda r: rank.get(r.value, int(r.value) + 1 if r.value.isdigit() else 9))
    if kind == "position":
        return sorted(rows, key=lambda r: int(r.value))
    if kind == "result":
        rank = {"won": 0, "lost": 1, "drawn": 2}
        return sorted(rows, key=lambda r: rank.get(r.value, 9))
    # Opposition: the teams they've played most, by balls on either side.
    return sorted(rows, key=lambda r: -(r.balls_faced + r.balls_bowled))


@router.get("/players/{player_id}/splits", response_model=Splits)
def player_splits(player_id: str, format: Annotated[Format | Literal["main"], Query()],
                  conn=Depends(get_conn)) -> Splits:
    if not conn.execute("SELECT 1 FROM players WHERE id = %s", (player_id,)).fetchone():
        raise HTTPException(404, "player not found")
    format = format_or_main(conn, player_id, format)
    rows = conn.execute("SELECT * FROM player_splits WHERE player_id = %s AND format = %s",
                        (player_id, format)).fetchall()
    by: dict[str, list[SplitRow]] = {k: [] for k in KINDS}
    for r in rows:
        by[r["split"]].append(_row(r))
    return Splits(player_id=player_id, format=format, **{k: _order(k, v) for k, v in by.items()})


class Ranks(BaseModel):
    player_id: str
    format: str
    min_balls_for_pool: int        # pool: players with this many balls on that side
    min_sample_to_rank: int        # the player needs this many to be ranked
    pool_batting: int
    pool_bowling: int
    metrics: list[cmp.Metric]


@router.get("/players/{player_id}/ranks", response_model=Ranks)
def player_ranks(player_id: str, format: Annotated[Format | Literal["main"], Query()],
                 conn=Depends(get_conn)) -> Ranks:
    format = format_or_main(conn, player_id, format)
    totals = cmp._totals(conn, player_id, format, None, None)
    if not totals:
        raise HTTPException(404, "no stats for this player in that format")
    pool = cmp.pool(conn, format)
    return Ranks(player_id=player_id, format=format, min_balls_for_pool=cmp.MIN_BALLS,
                 min_sample_to_rank=cmp.MIN_SAMPLE, pool_batting=pool.batting, pool_bowling=pool.bowling,
                 metrics=cmp._metrics(conn, totals, format))
