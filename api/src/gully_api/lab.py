"""What If Lab: any batter against any bowler, in a scenario the visitor sets.

The odds of each ball come from the match engine's ratings (both players' records, how the
batter goes against that kind of bowling and the bowler against that hand, the stage of
the innings, how long the batter has been in), reined in to fit real balls: see
scripts/lab_fit.py, which writes sim/data/lab.json. A duel is one batter facing one bowler for up
to ``balls`` legal balls, ending early if the bowler gets them out. Its figures are worked
out exactly from those odds, not sampled, so the same question always has the same answer.
Left out: wides, no-balls and byes, and run outs, which aren't the bowler's. The two
players' real meetings aren't fed in either: the page shows them beside this."""

import json
from functools import cache
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from .db import get_conn
from .sim.engine import _aggression, _Match
from .sim.profiles import Profile
from .sim.rates import OUTCOMES, PHASES, RUNS, Env, load_env
from .xi.service import PLAYABLE, profiles

router = APIRouter(prefix="/lab", tags=["lab"])

LabFormat = Literal["Test", "ODI", "T20I", "IPL", "W-T20I"]
Phase = Literal["PP", "middle", "death"]
Batter = Literal["new", "in", "set"]
Intent = Literal["safe", "normal", "attack"]
Ground = Literal["big", "normal", "small"]

# Balls the batter has already faced when the duel starts; they keep counting from there.
FACED: dict[str, int] = {"new": 0, "in": 15, "set": 30}
# The engine's own range of chase intent (see _aggression and _chase_aggression).
INTENT: dict[str, float] = {"safe": 0.75, "normal": 1.0, "attack": 1.5}
# Boundary rates on an easy or a hard day for them: about one standard deviation either
# way of the match-to-match spread fitted on IPL matches (conditions_sd in calibration.json).
GROUND: dict[str, float] = {"big": 0.77, "normal": 1.0, "small": 1.3}
THIN = 300      # balls on record below which the engine leans mostly on an average player


class LabPlayer(BaseModel):
    id: str
    name: str
    balls: int          # on record in this kind of cricket: faced (batter) or bowled (bowler)
    thin: bool


class DuelFigures(BaseModel):
    runs: float         # expected, over the whole duel
    runs_low: int       # half of all duels end between these two
    runs_high: int
    balls: float        # expected balls faced
    strike_rate: float
    out_pct: float      # chance the bowler gets them out
    dot_pct: float      # of balls faced
    boundary_pct: float


class Stage(BaseModel):
    phase: Phase
    figures: DuelFigures


class Odds(BaseModel):
    ball: int           # from this ball of the duel (0 = the first)...
    p: list[float]      # ...the chance of each of ``outcomes``


class Duel(BaseModel):
    format: LabFormat
    phase: Phase
    batter_state: Batter
    intent: Intent
    ground: Ground
    balls: int
    batter: LabPlayer
    bowler: LabPlayer
    figures: DuelFigures
    average: DuelFigures            # an average batter and bowler in the same scenario
    stages: list[Stage]             # the same duel at each stage of the innings
    outcomes: list[str]
    odds: list[Odds]                # for bowling it ball by ball in the browser
    wicket_kinds: dict[str, float]  # how the wicket would fall


def check_side(fmt: str, genders: set[str]) -> None:
    """Men's formats are for men and women's for women: their ratings don't share a scale."""
    if genders - {"female" if fmt.startswith("W-") else "male"}:
        raise HTTPException(422, "Women and men can't meet in the Lab: their ratings aren't on the same scale.")


@cache
def _fit() -> dict:
    return json.loads((Path(__file__).parent / "sim" / "data" / "lab.json").read_text())


def pair_odds(env: Env, bat: Profile, bowl: Profile, phase: str) -> list[float]:
    """Weights for one ball between these two, before the rest of the scenario: how far
    each outcome is from average for this pair, shrunk by the fitted ``spread``, on the
    format's fitted level. Wickets are the bowler's only."""
    fit = _fit()[env.name]
    one = [1.0] * 7
    vs_bowl = bat.bat_vs.get(bowl.kind, one) if bowl.kind else one
    vs_hand = bowl.bowl_vs.get(bat.hand, one) if bat.hand else one
    wicket, runs = fit["spread"]
    return [e * lvl * (a * b * c * d) ** (runs if i else wicket) for i, (e, lvl, a, b, c, d) in enumerate(zip(
        env.bat_env[phase], fit["level"][phase], bat.bat_ratio(phase, env), bowl.bowl_ratio(phase, env), vs_bowl, vs_hand))]


def figures(odds: list[list[float]]) -> DuelFigures:
    """Exact figures for a duel with these odds, ball by ball."""
    alive = {0: 1.0}                    # runs so far -> chance of being there, not out
    done: dict[int, float] = {}         # runs at the end -> chance
    faced = dots = fours = out = 0.0
    for p in odds:
        still = sum(alive.values())
        faced += still
        dots += still * (p[0] + p[1])
        fours += still * (p[5] + p[6])
        out += still * p[0]
        after: dict[int, float] = {}
        for runs, chance in alive.items():
            done[runs] = done.get(runs, 0.0) + chance * p[0]
            for i in range(1, len(p)):
                after[runs + RUNS[i]] = after.get(runs + RUNS[i], 0.0) + chance * p[i]
        alive = after
    for runs, chance in alive.items():
        done[runs] = done.get(runs, 0.0) + chance
    mean = sum(r * c for r, c in done.items())

    def at(share: float) -> int:
        acc = 0.0
        for r in sorted(done):
            acc += done[r]
            if acc >= share - 1e-9:
                return r
        return max(done)

    return DuelFigures(runs=round(mean, 1), runs_low=at(0.25), runs_high=at(0.75), balls=round(faced, 1),
                       strike_rate=round(100 * mean / faced, 1), out_pct=round(100 * out, 1),
                       dot_pct=round(100 * dots / faced, 1), boundary_pct=round(100 * fours / faced, 1))


def kinds(m: _Match, bat: Profile, bowl: Profile) -> dict[str, float]:
    """How the bowler's wicket would fall (the engine's mix, see credited_kind)."""
    m.credited_kind(bat, bowl)
    names, chances = m._kinds[(bat.id, bowl.id)]
    return {k: round(c, 4) for k, c in zip(names, chances)}


def duel(env: Env, bat: Profile, bowl: Profile, phase: str, state: str, intent: str,
         ground: str, balls: int) -> dict:
    m = _Match(env, 0, False)       # for its getting-set curves and wicket kinds

    def run(v: list[float], ph: str) -> list[list[float]]:
        v = [*v[:5], v[5] * GROUND[ground], v[6] * GROUND[ground]]
        return [_aggression(m.settled(v, FACED[state] + i, ph), INTENT[intent]) for i in range(balls)]

    by_phase = {ph: run(pair_odds(env, bat, bowl, ph), ph) for ph in PHASES}
    changes: list[Odds] = []
    for i, p in enumerate(by_phase[phase]):
        p = [round(x, 5) for x in p]
        if not changes or changes[-1].p != p:
            changes.append(Odds(ball=i, p=p))
    stages = [Stage(phase=ph, figures=figures(by_phase[ph])) for ph in PHASES]
    return {"figures": next(s.figures for s in stages if s.phase == phase), "stages": stages,
            "average": figures(run(_fit()[env.name]["average"][phase], phase)), "outcomes": list(OUTCOMES), "odds": changes,
            "wicket_kinds": kinds(m, bat, bowl)}


@router.get("/duel", response_model=Duel)
def get_duel(
    batter: Annotated[str, Query(max_length=64)],
    bowler: Annotated[str, Query(max_length=64)],
    format: LabFormat,
    conn=Depends(get_conn),
    phase: Phase = "middle",
    batter_state: Batter = "new",
    intent: Intent = "normal",
    ground: Ground = "normal",
    balls: Annotated[int, Query(ge=6, le=60)] = 12,
) -> Duel:
    """One batter against one bowler (for women, T20Is only: the engine isn't fitted on more)."""
    if batter == bowler:
        raise HTTPException(422, "Pick two different players.")
    found = {r["id"]: r["gender"] for r in conn.execute(
        "SELECT id, gender FROM players WHERE id = ANY(%s)", ([batter, bowler],)).fetchall()}
    for pid in (batter, bowler):
        if pid not in found:
            raise HTTPException(404, f"Player not found: {pid}")
    check_side(format, set(found.values()))
    prof = profiles(conn, format, [batter, bowler])
    bat, bowl = prof[batter], prof[bowler]
    return Duel(
        format=format, phase=phase, batter_state=batter_state, intent=intent, ground=ground, balls=balls,
        batter=LabPlayer(id=bat.id, name=bat.name, balls=bat.balls_faced, thin=bat.balls_faced < THIN),
        bowler=LabPlayer(id=bowl.id, name=bowl.name, balls=bowl.balls_bowled, thin=bowl.balls_bowled < THIN),
        **duel(load_env(PLAYABLE[format].env), bat, bowl, phase, batter_state, intent, ground, balls))
