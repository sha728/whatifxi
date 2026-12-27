import { fmt, type Matchup, type PhaseStats, type Ranks } from "@/lib/api";
import { standing } from "./metrics";

type Side = "bat" | "bowl";
const PHASE = { PP: "powerplay", middle: "middle overs", death: "death overs" } as const;
const MIN_PHASE = 120;   // balls before a phase says anything
const PAR_GAP = 0.1;     // 10% off par before a matchup counts

/** profile: how they play, neither good nor bad (their own phases compared). */
export interface Notes { profile: string[]; good: string[]; watch: string[] }

/** Scouting notes written by fixed rules from this page's own numbers: where the
 * player ranks, their phases, matchups against par and how they get out. No
 * judgement beyond the thresholds here, and nothing that isn't shown below. */
export function scout({ ranks, sides, phases, matchups, dismissals, limited }: {
  ranks: Ranks | null; sides: Side[]; phases: PhaseStats[]; matchups: Matchup[];
  dismissals: { kind: string; n: number }[]; limited: boolean;
}): Notes {
  const profile: string[] = [];
  const good: string[] = [];
  const watch: string[] = [];
  const m = (key: string) => ranks?.metrics.find((x) => x.key === key && x.qualified && x.percentile != null);
  const rank = (key: string, hi: string, lo: string | ((v: number) => string), value: (v: number) => string) => {
    const x = m(key);
    if (!x) return;
    if (x.percentile! >= 80) good.push(`${hi}: ${value(x.value!)}, ${standing(x.percentile)}.`);
    else if (x.percentile! <= 20) watch.push(`${typeof lo === "function" ? lo(x.value!) : lo}: ${value(x.value!)}, ${standing(x.percentile)}.`);
  };

  if (sides.includes("bat")) {
    rank("bat_avg", "Hard to dismiss", "Gets out cheaply", (v) => `averages ${fmt(v, 1)}`);
    if (limited) rank("bat_sr", "Scores quickly", "Scores slowly", (v) => `strike rate ${fmt(v, 1)}`);
    if (limited) rank("wins_added_bat", "Wins matches with the bat", (v) => (v < 0 ? "Batting has cost more wins than it's added" : "Batting adds little to results"), (v) => `${v > 0 ? "+" : ""}${fmt(v, 2)} wins added`);
    best(phases.filter((p) => p.role === "bat"), (p) => p.strike_rate ?? 0,
      (p) => `Scores fastest in the ${PHASE[p.phase]}: strike rate ${fmt(p.strike_rate, 1)} off ${fmt(p.balls)} balls.`, profile);
    for (const x of matchups.filter((x) => x.role === "bat" && !x.small_sample && x.runs_vs_par != null)) {
      const kind = x.split === "pace" ? "pace" : "spin";
      const pct = Math.round((x.runs_vs_par! - 1) * 100);
      if (x.runs_vs_par! >= 1 + PAR_GAP) good.push(`Scores ${pct}% more than par against ${kind}.`);
      if (x.runs_vs_par! <= 1 - PAR_GAP) watch.push(`Scores ${-pct}% less than par against ${kind}.`);
    }
    const outs = dismissals.reduce((a, d) => a + d.n, 0);
    const straight = dismissals.filter((d) => d.kind === "bowled" || d.kind === "lbw").reduce((a, d) => a + d.n, 0);
    if (outs >= 20 && straight / outs >= 0.35) {
      watch.push(`Bowled or LBW in ${Math.round((100 * straight) / outs)}% of dismissals: attack the stumps.`);
    }
  }
  if (sides.includes("bowl")) {
    if (limited) rank("bowl_econ", "Hard to score off", "Expensive", (v) => `economy ${fmt(v, 2)}`);
    rank("bowl_sr", "Takes wickets often", "Wickets come slowly", (v) => `one every ${fmt(v, 1)} balls`);
    if (limited) rank("wins_added_bowl", "Wins matches with the ball", (v) => (v < 0 ? "Bowling has cost more wins than it's added" : "Bowling adds little to results"), (v) => `${v > 0 ? "+" : ""}${fmt(v, 2)} wins added`);
    best(phases.filter((p) => p.role === "bowl"), (p) => -(p.economy ?? 99),
      (p) => `Tightest in the ${PHASE[p.phase]}: economy ${fmt(p.economy, 2)} over ${fmt(p.balls)} balls.`, profile, limited);
    for (const x of matchups.filter((x) => x.role === "bowl" && !x.small_sample && x.runs_vs_par != null)) {
      const hand = x.split === "L" ? "left-handers" : "right-handers";
      const pct = Math.round((x.runs_vs_par! - 1) * 100);
      if (x.runs_vs_par! <= 1 - PAR_GAP) good.push(`Concedes ${-pct}% less than par to ${hand}.`);
      if (x.runs_vs_par! >= 1 + PAR_GAP) watch.push(`Concedes ${pct}% more than par to ${hand}.`);
    }
  }
  return { profile, good: good.slice(0, 4), watch: watch.slice(0, 3) };
}

/** The standout phase, only when there are two or more to compare. */
function best(rows: PhaseStats[], score: (p: PhaseStats) => number,
  say: (p: PhaseStats) => string, into: string[], ok = true) {
  const enough = rows.filter((p) => p.balls >= MIN_PHASE);
  if (!ok || enough.length < 2) return;
  into.push(say(enough.reduce((a, b) => (score(b) > score(a) ? b : a))));
}

export function Scouting({ notes }: { notes: Notes }) {
  if (!notes.good.length && !notes.watch.length && !notes.profile.length) return null;
  // Only lists with something in them get a column; an empty one is a single line.
  const lists = ([["Strengths", notes.good, "bg-signal"], ["Weaknesses", notes.watch, "bg-foreground/40"]] as const)
    .filter(([, list]) => list.length);
  const empty = !notes.watch.length ? "No clear weakness in the numbers." : !notes.good.length ? "No standout strength in the numbers." : null;
  return (
    <div className="space-y-3">
      <div className={`grid grid-cols-1 gap-px border-y bg-border ${lists.length > 1 ? "md:grid-cols-2" : ""}`}>
        {notes.profile.length > 0 && (
          <div className="bg-background px-4 py-3.5 sm:px-5 md:col-span-full">
            <span className="label mr-3">Profile</span>
            <span className="text-sm leading-relaxed">{notes.profile.join(" ")}</span>
          </div>
        )}
        {lists.map(([t, list, dot]) => (
          <div key={t} className="bg-background p-4 sm:p-5">
            <div className="label mb-3">{t}</div>
            <ul className={`grid grid-cols-1 gap-x-10 gap-y-2.5 text-sm leading-relaxed ${lists.length === 1 ? "md:grid-cols-2" : ""}`}>
              {list.map((s) => (
                <li key={s} className="flex gap-3"><span className={`mt-2 size-1.5 shrink-0 ${dot}`} aria-hidden />{s}</li>
              ))}
            </ul>
          </div>
        ))}
        {empty && lists.length > 0 && (
          <div className="bg-background px-4 py-2.5 text-sm text-muted-foreground sm:px-5 md:col-span-full">{empty}</div>
        )}
      </div>
    </div>
  );
}
