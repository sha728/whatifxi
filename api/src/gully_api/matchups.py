"""How a player does against kinds of opponent: batters against pace and spin,
bowlers against left- and right-handed batters.

From player_matchups (built by the pipeline): observed counts (o_*) next to what
an average player got in the same matchup and the same matches (x_*: competition,
year and phase, times the league-wide ratio for that matchup). So besides plain
averages and strike rates, each split has a "par" index: 1.0 = exactly what an
average player managed against that kind of opponent in those games.

Formats are grouped as the pipeline groups them: Test, ODI, and T20 (all T20
cricket together: T20Is, the IPL and the other leagues)."""

from typing import Any, Literal, get_args

from pydantic import BaseModel

Family = Literal["Test", "ODI", "T20"]
FAMILY = {"Test": "Test", "ODI": "ODI", "T20I": "T20", "IPL": "T20", "T20": "T20"}
SPLITS = {"bat": ("pace", "spin"), "bowl": ("L", "R")}
SMALL_SAMPLE = 120          # balls: shown, but flagged as a small sample
_RUNS = {"ones": 1, "twos": 2, "threes": 3, "fours": 4, "sixes": 6}


class Matchup(BaseModel):
    fam: Family
    role: Literal["bat", "bowl"]
    split: str                  # bat: 'pace' / 'spin'; bowl: 'L' / 'R' (the batter's hand)
    balls: int
    runs: int                   # off the bat
    wickets: int                # bat: times out; bowl: wickets taken
    average: float | None       # runs per wicket
    strike_rate: float | None   # bat: runs per 100 balls; bowl: balls per wicket
    economy: float | None       # bowl: runs per six balls
    dot_pct: float
    boundary_pct: float
    runs_vs_par: float | None   # runs / an average player's runs in the same balls (bat: >1 good; bowl: <1 good)
    wickets_vs_par: float | None  # same for wickets (bat: <1 good; bowl: >1 good)
    small_sample: bool


def _ratio(o: float, x: float | None) -> float | None:
    return round(o / x, 3) if x else None


def build(row: dict[str, Any]) -> Matchup:
    balls = row["balls"] or 0
    runs = sum(k * (row[f"o_{c}"] or 0) for c, k in _RUNS.items())
    par_runs = sum(k * (row[f"x_{c}"] or 0) for c, k in _RUNS.items())
    wkts = row["o_wickets"] or 0
    bat = row["role"] == "bat"
    return Matchup(
        fam=row["fam"], role=row["role"], split=row["split"], balls=round(balls), runs=round(runs),
        wickets=round(wkts),
        average=round(runs / wkts, 2) if wkts else None,
        strike_rate=(round(100 * runs / balls, 1) if balls else None) if bat else (round(balls / wkts, 1) if wkts else None),
        economy=None if bat else (round(6 * runs / balls, 2) if balls else None),
        dot_pct=round(100 * (row["o_dots"] or 0) / balls, 1) if balls else 0.0,
        boundary_pct=round(100 * ((row["o_fours"] or 0) + (row["o_sixes"] or 0)) / balls, 1) if balls else 0.0,
        runs_vs_par=_ratio(runs, par_runs), wickets_vs_par=_ratio(wkts, row["x_wickets"]),
        small_sample=balls < SMALL_SAMPLE,
    )


def for_player(conn, player_id: str, fam: str | None = None) -> list[Matchup]:
    """Every matchup split for a player (one family if given), in a fixed order.
    Men's cricket only: women's T20 splits are in the table for the match engine, but
    aren't shown on pages yet."""
    rows = conn.execute("SELECT * FROM player_matchups WHERE player_id = %s AND fam = ANY(%s)",
                        (player_id, [fam] if fam else list(get_args(Family)))).fetchall()
    order = {s: i for i, s in enumerate(["Test", "ODI", "T20", "bat", "bowl", "pace", "spin", "L", "R"])}
    rows = sorted(rows, key=lambda r: (order.get(r["fam"], 9), order.get(r["role"], 9), order.get(r["split"], 9)))
    return [build(r) for r in rows if r["balls"]]
