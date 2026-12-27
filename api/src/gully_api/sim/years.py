"""A player as they were in one year: their career profile, moved by how that year went.

For scoring (or conceding) and for wickets, the year's rate is set against the player's
own career rate, each relative to what everyone managed in the same seasons, so faster
scoring all round doesn't look like form. A year is a small sample, so it is pulled back
by K balls of "same as ever". K comes from scripts/year_fit.py, which predicts half of a
player's year from the other half: a season's scoring rate tells you a lot, its average
very little. For runs K is the best found; for wickets it is the lowest that predicts
unseen matches about as well as ignoring the year altogether (within about 1%), so a
great year still shows."""

from dataclasses import dataclass, replace

from .profiles import Profile, _tilt, expected

# (runs, wickets), in balls.
K_BAT = {"T20": (500, 1000), "W-T20": (300, 750), "ODI": (1000, 1500), "Test": (1500, 2000)}
K_BOWL = {"T20": (500, 1000), "W-T20": (300, 1000), "ODI": (1500, 1000), "Test": (3000, 3000)}
CLAMP = (0.7, 1.45)
MIN_BALLS = 30      # faced or bowled in the year, or there's nothing to go on


@dataclass
class Tally:
    """Balls, runs and wickets, with the runs and wickets an average player would have had."""
    balls: float = 0.0
    runs: float = 0.0
    wickets: float = 0.0
    x_runs: float = 0.0
    x_wickets: float = 0.0

    def add(self, balls: float, runs: float, wickets: float, average: tuple[float, float], share: float = 1.0) -> None:
        self.balls += share * balls
        self.runs += share * runs
        self.wickets += share * wickets
        self.x_runs += share * balls * average[0]
        self.x_wickets += share * balls * average[1]


def _factor(got: float, average: float, career: float, balls: float, k: float) -> float:
    """The year over the career, after ``k`` balls at the career rate."""
    if average <= 0 or career <= 0:
        return 1.0
    usual = average * career
    f = (got + k * usual / balls) / (usual * (1 + k / balls))
    return min(max(f, CLAMP[0]), CLAMP[1])


def factors(year: Tally, career: Tally, k: tuple[int, int]) -> tuple[float, float] | None:
    if year.balls < MIN_BALLS or not career.x_runs or not career.x_wickets:
        return None
    return (_factor(year.runs, year.x_runs, career.runs / career.x_runs, year.balls, k[0]),
            _factor(year.wickets, year.x_wickets, career.wickets / career.x_wickets, year.balls, k[1]))


def _moved(vectors: dict[str, list[float]], f: tuple[float, float] | None) -> dict[str, list[float]]:
    if f is None:
        return vectors
    out = {}
    for phase, v in vectors.items():
        runs, wicket = expected(v)
        out[phase] = _tilt(v, wicket * f[1], runs * f[0])
    return out


def in_year(p: Profile, fam: str, bat: tuple[Tally, Tally], bowl: tuple[Tally, Tally]) -> Profile | None:
    """``p`` in that year; None when they hardly played. ``bat``, ``bowl``: (year, career)."""
    fb, fw = factors(*bat, K_BAT[fam]), factors(*bowl, K_BOWL[fam])
    if fb is None and fw is None:
        return None
    return replace(p, bat=_moved(p.bat, fb), bowl=_moved(p.bowl, fw))


__all__ = ["Tally", "in_year", "factors", "K_BAT", "K_BOWL", "MIN_BALLS"]
