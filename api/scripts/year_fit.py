"""How much should one year count in a player's rating for that year?

    pipeline/.venv/Scripts/python.exe api/scripts/year_fit.py      (needs the pipeline's parquet files)

The Lab rates a player for a year as their career rating moved by how that year compared
with their career (see sim/years.py). A short year is mostly luck, so it is pulled back by
K balls of "same as ever". This finds K: each player's year is split into odd and even
matches, one half predicts the other (career figures leave the predicted half out), and
the K with the smallest error on the unseen half wins. Rates are relative to the average
of that year, so faster scoring everywhere doesn't look like form."""

import duckdb

P = "pipeline/data/parquet/all"
FAM = {"T20": "('T20','IT20')", "ODI": "('ODI')", "Test": "('Test')", "W-T20": "('T20','IT20')"}
KS = (0, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000, 1e9)

for fam, types in FAM.items():
    for who, balls, runs, outs in (
            ("batter_id", "wides = 0", "runs_batter", "is_wicket AND player_out_id = batter_id"),
            ("bowler_id", "wides = 0", "runs_batter", "bowler_credited")):
        duckdb.sql(f"""CREATE OR REPLACE TEMP TABLE h AS
            WITH d AS (SELECT {who} AS pid, year(start_date::date) AS y, hash(match_id) % 2 AS half,
                              {runs} AS r, coalesce(({outs})::int, 0) AS w
                       FROM '{P}/deliveries.parquet'
                       WHERE gender = '{'female' if fam.startswith('W-') else 'male'}' AND match_type IN {types} AND NOT is_super_over AND {balls}),
                 l AS (SELECT y, avg(r) AS lr, avg(w) AS lw FROM d GROUP BY y)
            SELECT pid, y, half, count(*) AS n, sum(r) AS r, sum(w) AS w, count(*) * any_value(lr) AS er, count(*) * any_value(lw) AS ew
            FROM d JOIN l USING (y) GROUP BY ALL""")
        for what, o, e in (("runs", "r", "er"), ("wickets", "w", "ew")):
            rows = duckdb.sql(f"""
                WITH c AS (SELECT pid, sum(n) AS n, sum({o}) AS o, sum({e}) AS e FROM h GROUP BY pid)
                SELECT a.n, a.{o}, a.{e}, b.{o}, b.{e}, (c.o - b.{o}) / (c.e - b.{e})
                FROM h a JOIN h b ON a.pid = b.pid AND a.y = b.y AND a.half <> b.half JOIN c ON c.pid = a.pid
                WHERE c.n - a.n - b.n >= 500 AND a.n >= 30 AND b.n >= 30 AND c.o > b.{o}""").fetchall()
            loss = {}
            for k in KS:
                s = 0.0
                for n, ao, ae, bo, be, c in rows:
                    f = (ao + k * ae / n * c) / ((n + k) * ae / n * c)
                    s += (bo - be * c * f) ** 2 / be
                loss[k] = s / len(rows)
            best = min(loss, key=loss.get)
            print(f"{fam:5} {who[:-3]:6} {what:7} n={len(rows):6}  best K={best:g}  " +
                  " ".join(f"{k:g}:{loss[k] / loss[1e9]:.4f}" for k in KS[1:-1]), flush=True)
