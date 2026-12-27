"""How much do totals move when boundaries get easier or harder?

    api/.venv/Scripts/python.exe api/scripts/ground_fit.py      (needs the local database)

A real ground is known by its average first-innings total. The engine's ``ground`` scales
boundary rates instead, so the Lab needs the link between the two: total = factor ** e.
This plays average sides on easy and hard grounds and prints e for each format (ELASTICITY
in lab_teams.py)."""

import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import psycopg                                      # noqa: E402
from psycopg.rows import dict_row                   # noqa: E402

from gully_api.lab_teams import _named              # noqa: E402
from gully_api.sim import Team, load_env, simulate_match, simulate_test    # noqa: E402
from gully_api.xi.service import PLAYABLE            # noqa: E402

DB = "postgresql://gully11:gully11@localhost:5432/gully11"
with psycopg.connect(DB, row_factory=dict_row) as conn:
    for fmt, n in (("IPL", 700), ("T20I", 700), ("ODI", 350), ("Test", 250), ("W-T20I", 700)):
        a, b = ("Mumbai Indians:best", "Chennai Super Kings:best") if fmt == "IPL" else \
            ("India:2024", "Australia:2024") if fmt == "W-T20I" else ("India:best", "Australia:best")
        one, two = (Team(s.name, s.players, keeper=s.keeper) for s in _named(conn, fmt, a, b, ("", "")))
        env = load_env(PLAYABLE[fmt].env)
        sim = simulate_test if env.is_test else simulate_match
        mean = {g: sum(sim(one, two, env, i, commentary=False, ground=g).innings[0].runs for i in range(n)) / n
                for g in (0.8, 1.0, 1.25)}
        print(fmt, {g: round(m, 1) for g, m in mean.items()},
              "e =", round(math.log(mean[1.25] / mean[0.8]) / math.log(1.25 / 0.8), 3), flush=True)
