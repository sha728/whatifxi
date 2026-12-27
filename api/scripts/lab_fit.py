"""Fit and check the What If Lab's odds (gully_api/lab.py) on real balls.

The match engine's ratings put real batter-v-bowler balls in the right order but, taken
one pair at a time, run too high and spread too wide. So for the Lab each format gets:
  * ``spread``: a power (at most 1) on how far a pair is from average, for wickets and
    for runs, chosen on seasons the ratings hadn't seen (2024-26, rated as of each
    season's start) by log loss per ball;
  * ``level``: per stage of the innings, multipliers that make the odds, averaged over
    every ball of the format, match what happened. Fitted on the career ratings the Lab
    uses;
  * ``average``: what really happened per ball at each stage (the average pair).
Wickets are the bowler's only (no run outs), off balls that weren't wides or no-balls.

    uv run --with numpy python scripts/lab_fit.py      (from api/; about a minute; "-- W-T20I" for one format)
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import duckdb
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / "src"), str(HERE.parents[1] / "pipeline" / "src")]

from gully_api.sim.rates import PHASES, RUNS, load_env, wicket_context  # noqa: E402
from gully_pipeline.aggregate import TEST_PHASE  # noqa: E402
from validate_sim import DB, PQ, WOMENS_SIDES, load_profiles  # noqa: E402

OUT = HERE.parent / "src" / "gully_api" / "sim" / "data" / "lab.json"
STATS = {"IPL": "T20", "T20I": "T20", "ODI": "ODI", "Test": "Test", "W-T20I": "W-T20"}
WOMENS_FROM = 2018        # the matches the Lab's women's sides come from
HELD_OUT = (2024, 2026)
SPREADS = (0.5, 0.6, 0.7, 0.8, 0.9, 1.0)


def balls(con, fmt: str, edges: list[int]):
    """Every ball of the format: (year, phase, balls faced bucket, batter, bowler, outcome), counted."""
    bucket = "CASE " + " ".join(f"WHEN faced < {hi} THEN {i}" for i, hi in enumerate(edges[1:])) + f" ELSE {len(edges) - 1} END"
    # A format is men's or women's; for women, only the leading sides' recent matches.
    sides = "(" + ", ".join(f"'{t}'" for t in WOMENS_SIDES) + ")"
    only = (f" AND year(start_date) >= {WOMENS_FROM} AND batting_team IN {sides} AND bowling_team IN {sides}"
            if fmt.startswith("W-") else "")
    return con.execute(f"""
        WITH d AS (SELECT * FROM read_parquet('{PQ.as_posix()}/deliveries.parquet')
                   WHERE NOT is_super_over{only}),
        x AS (SELECT year(d.start_date) AS yr, {TEST_PHASE.format(table='d')} AS phase, d.*,
                     row_number() OVER (PARTITION BY d.match_id, d.innings, d.batter_id
                                        ORDER BY d.over, d.ball_in_over) - 1 AS faced
              FROM d JOIN match_formats f USING (match_id) WHERE f.format = ? AND coalesce(d.wides, 0) = 0)
        SELECT yr, phase, {bucket} AS b, batter_id, bowler_id,
               CASE WHEN bowler_credited THEN 0 WHEN runs_batter = 0 THEN 1 WHEN runs_batter = 1 THEN 2
                    WHEN runs_batter = 2 THEN 3 WHEN runs_batter = 4 THEN 5 WHEN runs_batter >= 6 THEN 6 ELSE 4 END AS o,
               count(*) AS n
        FROM x WHERE phase IS NOT NULL AND legal_ball_in_over IS NOT NULL AND coalesce(noballs, 0) = 0
             AND batter_id IS NOT NULL AND bowler_id IS NOT NULL AND NOT (is_wicket AND NOT bowler_credited)
        GROUP BY ALL""", [fmt]).fetchall()


class Rows:
    """Counted balls as arrays, with the engine's pair ratio for each."""

    def __init__(self, rows, profs, env):
        """``profs``: year -> {player id: Profile}."""
        curve = wicket_context()["set"][env.family]["factors"]
        cache, keep, ratio, base = {}, [], [], []
        for yr, ph, b, bat, bowl, o, n in rows:
            p = profs[yr]
            if bat not in p or bowl not in p:
                continue
            k = (yr, ph, bat, bowl)
            if k not in cache:
                A, B = p[bat], p[bowl]
                one = [1.0] * 7
                cache[k] = np.array(A.bat_ratio(ph, env)) * B.bowl_ratio(ph, env) \
                    * (A.bat_vs.get(B.kind, one) if B.kind else one) * (B.bowl_vs.get(A.hand, one) if A.hand else one)
            keep.append((PHASES.index(ph), o, n))
            ratio.append(cache[k])
            base.append(np.array(env.bat_env[ph]) * curve[ph][b])
        self.phase, self.o, self.n = (np.array(x) for x in zip(*keep))
        self.ratio, self.base = np.array(ratio), np.array(base)

    def odds(self, spread, level=None):
        power = np.array([spread[0]] + [spread[1]] * 6)
        v = self.base * self.ratio ** power
        if level is not None:
            v = v * level[self.phase]
        return v / v.sum(1, keepdims=True)

    def happened(self):
        t = np.zeros((3, 7))
        np.add.at(t, (self.phase, self.o), self.n)
        return t

    def level(self, spread):
        """Multipliers per phase that make average odds equal what happened."""
        real, c = self.happened(), np.ones((3, 7))
        for _ in range(12):
            p = self.odds(spread, c) * self.n[:, None]
            said = np.stack([p[self.phase == i].sum(0) for i in range(3)])
            c *= real / said
        return c

    def loss(self, spread, level):
        p = self.odds(spread, level)
        return float(-(np.log(p[np.arange(len(p)), self.o]) * self.n).sum() / self.n.sum())

    def thirds(self, spread, level):
        """Balls sorted by what the Lab says, in thirds: said v happened, per 100 balls."""
        p, out = self.odds(spread, level), []
        runs, got = p @ np.array(RUNS), np.array(RUNS)[self.o]
        for name, said, real in (("runs", runs, got), ("wickets", p[:, 0], self.o == 0)):
            idx = np.argsort(said)
            cut = np.searchsorted(np.cumsum(self.n[idx]), [self.n.sum() / 3, 2 * self.n.sum() / 3])
            out.append(name + " " + ", ".join(
                f"{100 * (said[g] * self.n[g]).sum() / self.n[g].sum():.1f}/{100 * (real[g] * self.n[g]).sum() / self.n[g].sum():.1f}"
                for g in np.split(idx, cut)))
        return "  ".join(out)


def fit(fmt: str) -> tuple[str, dict]:
    env = load_env(fmt)
    con = duckdb.connect(str(DB), read_only=True)
    rows = balls(con, fmt, wicket_context()["set"][env.family]["edges"])
    ids = {r[3] for r in rows} | {r[4] for r in rows}
    held = [r for r in rows if HELD_OUT[0] <= r[0] <= HELD_OUT[1]]
    new = Rows(held, {y: load_profiles(con, ids, env, STATS[fmt], as_of=y, half_life=0) for y in range(HELD_OUT[0], HELD_OUT[1] + 1)}, env)
    lines = []
    tried = {}
    for w in SPREADS:
        for r in SPREADS:
            tried[(w, r)] = new.loss((w, r), new.level((w, r)))
    best = min(tried, key=tried.get)
    career = load_profiles(con, ids, env, STATS[fmt])
    every = Rows(rows, {y: career for y in {r[0] for r in rows}}, env)
    level = every.level(best)
    real = every.happened()
    lines += [f"{fmt}: {every.n.sum():,} balls, {new.n.sum():,} unseen",
              f"  log loss on unseen balls: average pair {tried_average(new):.4f}, engine as is {tried[(1.0, 1.0)]:.4f}, "
              f"spread {best} {tried[best]:.4f}",
              f"  unseen, said/happened by third: {new.thirds(best, new.level(best))}",
              f"  career ratings, all balls:      {every.thirds(best, level)}",
              f"  before (engine as is):          {every.thirds((1.0, 1.0), None)}"]
    return "\n".join(lines), {"spread": list(best), "level": {p: [round(float(x), 4) for x in level[i]] for i, p in enumerate(PHASES)},
                              "average": {p: [round(float(x), 5) for x in real[i] / real[i].sum()] for i, p in enumerate(PHASES)}}


def tried_average(rows: Rows) -> float:
    return rows.loss((0.0, 0.0), rows.level((0.0, 0.0)))


if __name__ == "__main__":
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor(2) as pool:
        wanted = sys.argv[1:] or list(STATS)
        done = dict(zip(wanted, pool.map(fit, wanted)))
    for text, _ in done.values():
        print(text)
    kept = json.loads(OUT.read_text()) if OUT.exists() else {}
    OUT.write_text(json.dumps({**kept, **{k: v for k, (_, v) in done.items()}}, indent=1) + "\n")
