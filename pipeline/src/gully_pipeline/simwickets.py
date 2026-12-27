"""How batters play themselves in, and how bowlers take their wickets.

Writes ``api/src/gully_api/sim/data/set_and_dismissals.json`` (committed;
regenerate when the data refreshes, with ``gully-pipeline simwickets``):

* ``set``: per format family and phase, outcome multipliers (W, 0, 1, 2, 3, 4, 6) by the
  balls a batter has already faced in the innings. Each one is what batters did
  on those balls divided by what their own record in that phase says they do,
  summed over established batters (1,000+ balls in the family), so better
  batters lasting longer doesn't count as "getting set". Each outcome is then
  rescaled to average 1 over every batter's balls (tail-enders included), so
  the format's overall rates are unchanged, only spread differently across an
  innings.
* ``dismissals``: per family and bowling kind (pace / spin / all), the share of
  a bowler's wickets that are bowled, lbw, caught, caught and bowled, stumped or
  hit wicket. The simulator mixes these with each bowler's and batter's own
  record (player_wicket_kinds, player_dismissals).
"""

from __future__ import annotations

import json
from pathlib import Path

import duckdb

from .aggregate import TEST_PHASE
from .paths import PIPELINE_ROOT

OUT_PATH = PIPELINE_ROOT.parent / "api" / "src" / "gully_api" / "sim" / "data" / "set_and_dismissals.json"

# Balls already faced when the ball is bowled: bucket i covers [EDGES[i], EDGES[i+1]).
EDGES = [0, 3, 6, 10, 15, 20, 30, 50, 80]
MIN_BATTER_BALLS = 1000
MIN_BUCKET_BALLS = 5000   # below this a bucket copies the one before it
CREDITED = ("bowled", "lbw", "caught", "caught and bowled", "stumped", "hit wicket")
RETIRED = "('retired hurt', 'retired not out', 'retired out')"
FAM = "CASE f.format WHEN 'ODI' THEN 'ODI' WHEN 'Test' THEN 'Test' ELSE 'T20' END"


def _set_curves(con, fam: str = FAM, formats: str = "TRUE") -> dict:
    bucket = "CASE " + " ".join(f"WHEN faced < {hi} THEN {i}" for i, hi in enumerate(EDGES[1:])) + \
             f" ELSE {len(EDGES) - 1} END"
    con.execute(f"""
        CREATE OR REPLACE TEMP TABLE sb AS
        SELECT {fam} AS fam, {TEST_PHASE.format(table='d')} AS phase, d.batter_id,
               row_number() OVER (PARTITION BY d.match_id, d.innings, d.batter_id
                                  ORDER BY d.over, d.ball_in_over) - 1 AS faced,
               CASE WHEN d.is_wicket AND d.player_out_id = d.batter_id
                         AND d.wicket_kind NOT IN {RETIRED} THEN 0
                    WHEN d.runs_batter = 0 THEN 1 WHEN d.runs_batter = 1 THEN 2
                    WHEN d.runs_batter = 2 THEN 3 WHEN d.runs_batter = 4 THEN 5
                    WHEN d.runs_batter >= 6 THEN 6 ELSE 4 END AS o
        FROM d JOIN match_formats f USING (match_id)
        WHERE coalesce(d.wides, 0) = 0 AND {formats};
        CREATE OR REPLACE TEMP TABLE sok AS
            SELECT fam, batter_id FROM sb GROUP BY ALL HAVING count(*) >= {MIN_BATTER_BALLS};
        CREATE OR REPLACE TEMP TABLE srate AS
            WITH c AS (SELECT fam, phase, batter_id, o, count(*)::DOUBLE AS n
                       FROM sb JOIN sok USING (fam, batter_id) GROUP BY ALL)
            SELECT fam, phase, batter_id, o, n / sum(n) OVER (PARTITION BY fam, phase, batter_id) AS p FROM c;
    """)
    rows = con.execute(f"""
        WITH balls AS (SELECT sb.*, {bucket} AS bk FROM sb JOIN sok USING (fam, batter_id)),
        cnt AS (SELECT fam, bk, phase, batter_id, count(*) AS n FROM balls GROUP BY ALL),
        obs AS (SELECT fam, bk, o, count(*)::DOUBLE AS obs FROM balls GROUP BY ALL),
        exp AS (SELECT cnt.fam, bk, srate.o, sum(cnt.n * srate.p) AS exp
                FROM cnt JOIN srate USING (fam, phase, batter_id) GROUP BY ALL),
        tot AS (SELECT fam, bk, sum(n) AS balls FROM cnt GROUP BY ALL)
        SELECT exp.fam, exp.bk, tot.balls, exp.o, coalesce(obs.obs, 0) / exp.exp
        FROM exp LEFT JOIN obs USING (fam, bk, o) JOIN tot USING (fam, bk)
        ORDER BY 1, 2, 4
    """).fetchall()
    out: dict = {}
    for fam, bk, balls, o, f in rows:
        cur = out.setdefault(fam, {"edges": EDGES, "balls": [0] * len(EDGES), "factors": [[1.0] * 7 for _ in EDGES]})
        cur["balls"][bk] = int(balls)
        cur["factors"][bk][o] = round(f, 4)
    for cur in out.values():
        for i in range(1, len(EDGES)):
            if cur["balls"][i] < MIN_BUCKET_BALLS:
                cur["factors"][i] = cur["factors"][i - 1]
    # A player's record in a phase already includes being new in it: openers are
    # always new in the powerplay. So within each phase, rescale each outcome to
    # average 1 over every batter's balls (tail-enders included, who spend far more
    # of their balls new): a phase's overall rates stay put, only who gets them moves.
    share: dict = {}
    for fam, phase, bk, n in con.execute(
            f"SELECT fam, phase, {bucket} AS bk, count(*) FROM sb GROUP BY ALL").fetchall():
        share.setdefault(fam, {}).setdefault(phase, [0] * len(EDGES))[bk] = n
    for fam, cur in out.items():
        pooled = cur.pop("factors")
        cur["factors"] = {}
        for phase, w in sorted(share[fam].items()):
            fs = [list(f) for f in pooled]
            for o in range(7):
                mean = sum(wb * f[o] for wb, f in zip(w, fs)) / sum(w)
                for f in fs:
                    f[o] = round(f[o] / mean, 4)
            cur["factors"][phase] = fs
    return out


def _dismissal_mix(con, fam: str = FAM, formats: str = "TRUE") -> dict:
    kinds = ", ".join(f"'{k}'" for k in CREDITED)
    rows = con.execute(f"""
        SELECT {fam} AS fam, coalesce(p.bowling_style, 'unknown') AS style, d.wicket_kind, count(*)
        FROM d JOIN match_formats f USING (match_id) LEFT JOIN players p ON p.id = d.bowler_id
        WHERE d.is_wicket AND d.wicket_kind IN ({kinds}) AND {formats}
        GROUP BY ALL
    """).fetchall()
    counts: dict = {}
    for fam, style, kind, n in rows:
        for key in ({style, "all"} - {"unknown"}):
            c = counts.setdefault(fam, {}).setdefault(key, dict.fromkeys(CREDITED, 0))
            c[kind] += n
    return {fam: {k: {kind: round(n / sum(c.values()), 5) for kind, n in c.items()} for k, c in by.items()}
            for fam, by in counts.items()}


def build_simwickets(parquet_dir: Path, db_path: Path, out: Path = OUT_PATH) -> dict:
    pq = parquet_dir.as_posix()
    with duckdb.connect(str(db_path), read_only=True) as con:
        # Men's cricket only, like the simulator.
        con.execute(f"CREATE TEMP VIEW d AS SELECT * FROM read_parquet('{pq}/deliveries.parquet') "
                    "WHERE NOT is_super_over AND coalesce(gender, 'male') = 'male'")
        result = {"set": _set_curves(con), "dismissals": _dismissal_mix(con)}
    old = json.loads(out.read_text()) if out.exists() else {}
    for part in result:         # women's families are kept (build_womens_simwickets)
        result[part].update({k: v for k, v in old.get(part, {}).items() if k.startswith("W")})
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, indent=1))
    return result


def build_womens_simwickets(parquet_dir: Path, db_path: Path, out: Path = OUT_PATH) -> dict:
    """Adds (or refreshes) women's T20s, leaving the men's families as they are."""
    result = json.loads(out.read_text())
    only = ("'W-T20'", "f.format = 'W-T20'")
    with duckdb.connect(str(db_path), read_only=True) as con:
        con.execute(f"CREATE TEMP VIEW d AS SELECT * FROM read_parquet('{parquet_dir.as_posix()}/deliveries.parquet') "
                    "WHERE NOT is_super_over AND gender = 'female'")
        new = {"set": _set_curves(con, *only), "dismissals": _dismissal_mix(con, *only)}
    for part, by in new.items():
        result[part].update(by)
    out.write_text(json.dumps(result, indent=1))
    return new
