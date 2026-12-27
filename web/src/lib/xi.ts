// XI Builder: types and calls for /api/v1/xi. Spins, series and saved challenges
// are user-specific, so nothing here is cached.

import { API_URL, NotFound, type Role } from "@/lib/api";

export const XI_FORMATS = ["Test", "ODI", "T20I", "IPL"] as const;
export type XIFormat = (typeof XI_FORMATS)[number];

export const XI_COPY: Record<XIFormat, { title: string; blurb: string; unit: string }> = {
  Test: { title: "Test", blurb: "Bradman, Sobers, Warne and co. await.", unit: "nation" },
  ODI: { title: "ODI", blurb: "Fifty overs a side.", unit: "nation" },
  T20I: { title: "T20I", blurb: "Twenty overs a side.", unit: "nation" },
  IPL: { title: "IPL", blurb: "Four overseas players at most.", unit: "franchise" },
};

export interface Candidate {
  id: string;
  person: string;
  name: string;
  kind: "modern" | "legend";
  role: Role;
  country: string | null;
  matches: number;
  runs: number | null;
  bat_avg: number | null;
  bat_sr: number | null;
  wickets: number | null;
  /** Runs conceded per wicket; null without a wicket. */
  bowl_avg: number | null;
  bowl_econ: number | null;
  years: string;
  value: number;
  /** Opened in at least 40% of their innings in this format. */
  opener: boolean;
  spinner: boolean;
  /** Batting positions (1-11) this player may take. */
  slots: number[];
  /** Their real captaincy record in this format (or the closest one), if any. */
  captaincy?: CaptainRecord | null;
}

/** A captaincy record and the tactical rating (0..1) it gives in the simulator. */
export interface CaptainRecord { format: string; matches: number; won: number; lost: number; win_pct: number | null; rating: number }

export interface CaptainInfo { id: string | null; name: string | null; rating: number; record: CaptainRecord | null }

export interface Position {
  slot: number;
  label: string;
  short: string;
}

/** A candidate as the draft sees it: the slots it could take right now (best
 * first), or why it can't be picked. */
export interface DraftCandidate extends Candidate {
  options: number[];
  why: string | null;
  /** Plays for this draw's Greats, so can't be picked (the only way the draft reveals them). */
  greats: boolean;
}

export interface RevealedSpin {
  spin: number;
  era: string;
  side: string;
  candidates: DraftCandidate[];
  /** Only the latest spin is open; spinning again locks it. */
  open: boolean;
  /** Players taken from this spin (up to max_per_spin). */
  picks: { id: string; slot: number }[];
}

export interface LineupSlot extends Position {
  spin: number | null;
  player: Candidate | null;
  /** Taken from an earlier spin: can move in the order, can't be put back. */
  locked: boolean;
  /** Slots this player may move to (swapping with whoever is there). */
  targets: number[];
}

export interface DraftView {
  id: string;
  format: XIFormat;
  seed: number;
  daily: string | null;
  rival: string | null;
  challenge: string | null;
  positions: Position[];
  reel: { eras: string[]; sides: string[] };
  revealed: number;
  total: number;
  spins: RevealedSpin[];
  lineup: LineupSlot[];
  can_spin: boolean;
  /** Why you can't spin again right now (null if you can, or all spins are out). */
  spin_block: string | null;
  max_per_spin: number;
  /** Your chosen captain (a pick), and who leads if you don't choose. */
  captain: string | null;
  captain_auto: string | null;
  status: { picked: number; openers: number; keeper_top6: boolean; overseas: number | null; ready: boolean };
}

/** Player of the match (or series): best impact score, see api sim/awards.py. */
export interface Award {
  id: string;
  name: string;
  team: string;
  score: number;
  figures: string;          // "87* (52) and 2/24", or for a series "312 runs and 4 wickets"
  matches?: number;
}

/** Formats where you can captain the series, choosing the bowler for every over. */
export const CAPTAIN_FORMATS: XIFormat[] = ["T20I", "IPL"];

/** Someone who may bowl the over a captained match is waiting on, with their figures so far. */
export interface BowlOption {
  id: string;
  name: string;
  role: Role;
  kind: "pace" | "spin" | null;
  regular: boolean;          // one of the side's usual bowlers (else a part-timer)
  overs: string;
  runs: number;
  wickets: number;
  overs_left: number;
}

/** A match you captain: so far, waiting for your next bowler, or finished. */
export type LiveMatch =
  | { n: number; status: "bowl"; match: FullMatch; key: string; over: number; innings: number;
      options: BowlOption[]; suggested: string; series: MatchSummary[] }
  | { n: number; status: "done"; match: FullMatch; series: MatchSummary[] };

export interface MatchSummary {
  match: number;
  winner: string | null;
  result: "win" | "draw" | "tie" | "super over";
  margin: string;
  scores: { team: string; runs: number; wickets: number; overs: string; declared: boolean }[];
  top_scorer: { name: string; runs: number; balls: number };
  best_bowler: { name: string; wickets: number; runs: number };
  player_of_match?: Award | null;
}

export interface SeriesResult {
  won: number;
  lost: number;
  drawn: number;
  tied: number;
  verdict: string;
  player_of_series?: Award | null;   // missing on series played before awards existed
  stats?: SeriesStats;               // filled in for older series when they're opened
}

/** The series' leading run-scorers and wicket-takers, both sides. */
export interface SeriesStats {
  batting: {
    id: string; name: string; team: string; matches: number; innings: number; not_out: number;
    runs: number; balls: number; fours: number; sixes: number; high: string;
    fifties: number; hundreds: number; average: number | null; strike_rate: number | null;
  }[];
  bowling: {
    id: string; name: string; team: string; matches: number; overs: string; balls: number;
    runs: number; wickets: number; maidens: number; best: string; five_fors: number;
    average: number | null; economy: number; strike_rate: number | null;
  }[];
}

export interface Challenge {
  slug: string;
  format: XIFormat;
  seed: number;
  daily: string | null;
  picks: string[];
  slots?: number[];
  xi: (Candidate & { order: number })[];
  opponent: string;
  result: SeriesResult;
  matches: MatchSummary[];
  created_at?: string;
  captain?: string | null;
  captains?: { mine: CaptainInfo; them: CaptainInfo } | null;
}

export interface BallEvent {
  inns: number;
  ball: string;
  bowler: string;
  batter: string;
  kind: "runs" | "wicket" | "wide" | "noball";
  runs: number;
  bat_runs?: number;
  byes?: number;
  out?: string;
  how?: string;
  wicket_kind?: string;
  fielder?: string | null;
  score: string;
  text: string;
}

export interface InningsCard {
  batting: string;
  bowling: string;
  runs: number;
  wickets: number;
  overs: string;
  target: number | null;
  declared?: boolean;
  extras: { wides: number; noballs: number; byes: number };
  batting_card: { id: string; name: string; runs: number; balls: number; fours: number; sixes: number; how_out: string | null }[];
  bowling_card: { id: string; name: string; overs: string; maidens: number; runs: number; wickets: number; wides: number; noballs: number }[];
  fall_of_wickets: string[];
}

/** An IPL Impact Player change: ``in`` came on for ``out`` (who took no further part). */
export interface ImpactSub {
  team: string;
  in: string;
  in_name: string;
  out: string;
  out_name: string;
  when: "start" | "break" | "live";   // live: brought on by the captain during the match (see ``at``)
  at?: string;                        // "after over 12", "after the fall of wicket 3", ...
  from_innings: number;
}

export interface FullMatch {
  seed: number;
  env: string;
  teams: [string, string];
  innings: InningsCard[];
  winner: string | null;
  margin: string;
  result: "win" | "draw" | "tie" | "super over" | "in progress";
  commentary: BallEvent[];
  win_prob: [string, number][];
  /** A tie settled by super overs: their innings, in order (one over each). */
  super_overs?: InningsCard[];
  player_of_match?: Award | null;
  impact?: ImpactSub[];
  toss?: { winner: string; decision: "bat" | "bowl"; captain: string | null; called_right: boolean } | null;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      ...init,
      cache: "no-store",
      headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    // The browser only says "Failed to fetch": the API is down or unreachable.
    throw new Error("Can't reach the game server. Check that the API is running and try again.");
  }
  if (res.status === 404) throw new NotFound(path);
  if (!res.ok) {
    let detail = `API ${res.status}`;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") detail = body.detail;
    } catch {}
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

const post = (body?: unknown) => ({ method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
const draftPath = (id: string) => `/xi/drafts/${encodeURIComponent(id)}`;

export const xiApi = {
  newDraft: (format: XIFormat, opts: { seed?: number; daily?: boolean; vs?: string }) =>
    call<DraftView>("/xi/drafts", post({ format, ...opts })),
  draft: (id: string) => call<DraftView>(draftPath(id)),
  spin: (id: string) => call<DraftView>(`${draftPath(id)}/spin`, post()),
  pick: (id: string, spin: number, player: string, slot?: number) =>
    call<DraftView>(`${draftPath(id)}/pick`, post({ spin, player, slot })),
  unpick: (id: string, player: string) =>
    call<DraftView>(`${draftPath(id)}/pick/${encodeURIComponent(player)}`, { method: "DELETE" }),
  move: (id: string, from: number, to: number) => call<DraftView>(`${draftPath(id)}/move`, post({ from, to })),
  captain: (id: string, player: string | null) => call<DraftView>(`${draftPath(id)}/captain`, post({ player })),
  play: (id: string) => call<{ slug: string; rival: string | null }>(`${draftPath(id)}/play`, post()),
  live: (id: string, n: number) => call<LiveMatch>(`${draftPath(id)}/live/${n}`),
  bowl: (id: string, n: number, key: string, bowler: string) =>
    call<LiveMatch>(`${draftPath(id)}/live/${n}/bowl`, post({ key, bowler })),
  challenge: (slug: string) => call<Challenge>(`/xi/challenge/${encodeURIComponent(slug)}`),
  match: (slug: string, n: number) => call<FullMatch>(`/xi/challenge/${encodeURIComponent(slug)}/match/${n}`),
  leaderboard: (format: XIFormat, opts: { day?: string; draft?: string | null } = {}) => {
    const q = new URLSearchParams();
    if (opts.day) q.set("day", opts.day);
    if (opts.draft) q.set("draft", opts.draft);
    return call<Leaderboard>(`/xi/leaderboard/${format}${q.size ? `?${q}` : ""}`);
  },
  nameEntry: (draftId: string, name: string) =>
    call<{ ok: boolean; name: string }>(`/xi/leaderboard/entries/${encodeURIComponent(draftId)}/name`,
      { method: "PUT", body: JSON.stringify({ name }) }),
};

export interface BoardRow {
  rank: number;
  name: string | null;
  slug: string;
  won: number;
  lost: number;
  tied: number;
  drawn: number;
  points: number;
  run_diff: number;
  you: boolean;
}

export interface Leaderboard {
  format: XIFormat;
  day: string;
  today: string;
  total: number;
  rows: BoardRow[];
  you: BoardRow | null;
}

// The daily draft this browser played, per format and day: the leaderboard knows
// you by it (there are no accounts), and only its holder can name the entry.
const dailyKey = (format: string, day: string) => `gully11:daily:${format}:${day}`;
export function rememberDaily(format: string, day: string, draftId: string) {
  try { localStorage.setItem(dailyKey(format, day), draftId); } catch { /* storage blocked */ }
}
export function dailyDraft(format: string, day: string): string | null {
  try { return localStorage.getItem(dailyKey(format, day)); } catch { return null; }
}

/** "W3 L2", with ties and draws when there are any. */
export function recordText(r: Pick<BoardRow, "won" | "lost" | "tied" | "drawn">): string {
  return [`W${r.won}`, `L${r.lost}`, r.drawn ? `D${r.drawn}` : "", r.tied ? `T${r.tied}` : ""].filter(Boolean).join(" ");
}

export const isOverseas = (c: Pick<Candidate, "country">) => !!c.country && c.country !== "India";
export const KEEPER_SLOT = 6;

/** "Captained 68 Tests, won 59%" */
export function captainText(r: CaptainRecord): string {
  const unit = r.format === "IPL" ? "IPL matches" : `${r.format}s`;
  return `Captained ${r.matches} ${unit}${r.win_pct != null ? `, won ${Math.round(r.win_pct)}%` : ""}`;
}

/** The innings a commentary ball belongs to: 1.. the match innings, then the super overs. */
export function cardFor(match: FullMatch, inns: number): InningsCard | undefined {
  return inns <= match.innings.length ? match.innings[inns - 1] : match.super_overs?.[inns - match.innings.length - 1];
}

/** 0 for a regular innings, else which super-over innings (1, 2, ...). */
export function superOverNo(match: FullMatch, inns: number): number {
  return Math.max(0, inns - match.innings.length);
}
