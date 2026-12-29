// Typed client for the What If XI API. Used from server components (SSR) and,
// for search/typeahead, from the browser.

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000/api/v1";

export const MEN_FORMATS = ["Test", "ODI", "T20I", "IPL", "T20"] as const;
/** Women's cricket has formats of its own, so men's and women's numbers never mix. */
export const WOMEN_FORMATS = ["W-ODI", "W-T20I", "WPL", "W-T20"] as const;
export const FORMATS = [...MEN_FORMATS, ...WOMEN_FORMATS] as const;
export type Format = (typeof FORMATS)[number];

export type Gender = "male" | "female";
export const formatsFor = (g: Gender): readonly Format[] => (g === "female" ? WOMEN_FORMATS : MEN_FORMATS);
export const genderOf = (f: Format): Gender => ((WOMEN_FORMATS as readonly string[]).includes(f) ? "female" : "male");
/** The format a page opens on when none is asked for. */
export const defaultFormat = (g: Gender): Format => (g === "female" ? "WPL" : "IPL");

// Women's formats read the same as the men's: the Men / Women switch says which.
export const FORMAT_LABEL: Record<Format, string> = {
  Test: "Test",
  ODI: "ODI",
  T20I: "T20I",
  IPL: "IPL",
  T20: "All T20",
  "W-ODI": "ODI",
  "W-T20I": "T20I",
  WPL: "WPL",
  "W-T20": "All T20",
};

export type Role = "BAT" | "BOWL" | "AR" | "WK";
export const ROLE_LABEL: Record<Role, string> = {
  BAT: "Batter",
  BOWL: "Bowler",
  AR: "All-rounder",
  WK: "Wicketkeeper",
};

export interface PlayerSummary {
  id: string;
  name: string;
  full_name: string | null;
  unique_name: string | null;
  country: string | null;
  role: Role;
  capped: boolean;
  era_start: number | null;
  era_end: number | null;
  matches: number;
  gender?: Gender;
  format_matches: number | null;
  runs: number | null;
  bat_avg: number | null;
  bat_sr: number | null;
  wickets: number | null;
  bowl_econ: number | null;
  /** The format their page opens on (from an API that sends it). */
  main_format?: Format | null;
}

export interface SearchResult {
  total: number;
  items: PlayerSummary[];
}

export interface FormatStats {
  format: Format;
  season?: string;
  matches: number;
  bat_innings: number;
  runs: number;
  balls_faced: number;
  not_outs: number;
  highest: number | null;
  fifties: number;
  hundreds: number;
  fours: number;
  sixes: number;
  bat_avg: number | null;
  bat_sr: number | null;
  bowl_innings: number;
  balls_bowled: number;
  runs_conceded: number;
  wickets: number;
  best_bowling: string | null;
  five_wkts: number;
  bowl_econ: number | null;
  bowl_avg: number | null;
  bowl_sr: number | null;
  bowl_dot_pct: number | null;
  catches: number;
  stumpings: number;
}

export interface PhaseStats {
  format: Format;
  phase: "PP" | "middle" | "death";
  role: "bat" | "bowl";
  balls: number;
  runs: number;
  wickets: number;
  dot_pct: number | null;
  four_pct: number | null;
  six_pct: number | null;
  dismissal_rate: number | null;
  strike_rate: number | null;
  economy: number | null;
}

export interface VenueSplit {
  format: Format;
  venue_id: string;
  venue_name: string;
  city: string | null;
  bat_innings: number;
  runs: number;
  balls_faced: number;
  highest: number | null;
  bat_avg: number | null;
  bat_sr: number | null;
  balls_bowled: number;
  runs_conceded: number;
  wickets: number;
  bowl_econ: number | null;
}

export interface PlayerProfile {
  player: {
    id: string;
    name: string;
    full_name: string | null;
    unique_name: string | null;
    cricinfo_id: string | null;
    country: string | null;
    role: Role;
    batting_hand: string | null;
    gender: Gender;
    bowling_style: string | null;
    bowling_arm?: string | null;
    bowling_type?: string | null;
    capped: boolean;
    era_start: number | null;
    era_end: number | null;
    matches: number;
  };
  formats: FormatStats[];
  seasons: FormatStats[];
  /** A freely licensed Wikimedia Commons photo and its credit (pipeline `portraits`). */
  portrait?: { file: string; author: string; licence: string; licence_url: string | null } | null;
  /** Sides they played for, per format, most matches first. */
  teams?: { format: Format; team: string; first: string; last: string; matches: number }[];
  phases: PhaseStats[];
  dismissals: { format: Format; kind: string; n: number }[];
  venues: VenueSplit[];
  matchups: Matchup[];
}

/** Test, ODI, or all T20 cricket together (T20Is, the IPL and the leagues). */
export type Family = "Test" | "ODI" | "T20";
/** Matchup families (men's cricket only: women's formats have none). */
export const FAMILY: Partial<Record<Format, Family>> = { Test: "Test", ODI: "ODI", T20I: "T20", IPL: "T20", T20: "T20" };

/** A player against one kind of opponent: a batter against pace or spin, a bowler
 * against left- or right-handed batters. "vs par" compares with what an average
 * player got against that kind of opponent in the same matches (1 = par). */
export interface Matchup {
  fam: Family;
  role: "bat" | "bowl";
  split: "pace" | "spin" | "L" | "R";
  balls: number;
  runs: number;
  wickets: number;
  average: number | null;
  /** Batting: runs per 100 balls. Bowling: balls per wicket. */
  strike_rate: number | null;
  economy: number | null;
  dot_pct: number;
  boundary_pct: number;
  runs_vs_par: number | null;
  wickets_vs_par: number | null;
  small_sample: boolean;
}

/** Game-state stats (pipeline gamestate.py): limited overs only, in their own section. */
export const IMPACT_KEYS = new Set(["wins_added_bat", "impact_bat", "wins_added_bowl", "impact_bowl"]);

export interface Metric {
  key: string;
  label: string;
  side: "bat" | "bowl";
  higher_is_better: boolean;
  value: number | null;
  percentile: number | null;
  qualified: boolean;
}

/** One slice of a player's career (batting first, No. 3, in wins, v Australia...). */
export interface SplitRow {
  value: string;
  bat_matches: number;
  bat_innings: number;
  runs: number;
  balls_faced: number;
  outs: number;
  bat_avg: number | null;
  bat_sr: number | null;
  bat_dot_pct: number | null;
  boundary_pct: number | null;
  fours: number;
  sixes: number;
  bowl_matches: number;
  bowl_innings: number;
  balls_bowled: number;
  runs_conceded: number;
  wickets: number;
  bowl_econ: number | null;
  bowl_avg: number | null;
  bowl_sr: number | null;
  bowl_dot_pct: number | null;
}

export type SplitKind = "innings" | "position" | "result" | "opposition";

export interface Splits {
  player_id: string;
  format: Format;
  innings: SplitRow[];
  position: SplitRow[];
  result: SplitRow[];
  opposition: SplitRow[];
}

/** Where a player's career numbers in one format rank among qualified players. */
export interface Ranks {
  player_id: string;
  format: Format;
  min_balls_for_pool: number;
  min_sample_to_rank: number;
  pool_batting: number;
  pool_bowling: number;
  metrics: Metric[];
}

export interface Comparison {
  format: Format;
  from_year: number | null;
  to_year: number | null;
  min_balls_for_percentiles: number;
  min_sample_to_rank: number;
  players: {
    id: string;
    name: string;
    full_name: string | null;
    country: string | null;
    role: Role;
    totals: Record<string, number>;
    metrics: Metric[];
    /** Career, in this format's family; not narrowed by the year range. */
    matchups: Matchup[];
  }[];
}

export interface VenueSummary {
  id: string;
  name: string;
  city: string | null;
  matches: number;
}

export interface VenueFormat {
  format: Format;
  matches: number;
  first_year: number | null;
  last_year: number | null;
  avg_first_innings: number | null;
  avg_first_innings_recent: number | null;
  matches_recent: number | null;
  avg_first_innings_wickets: number | null;
  chasing_win_pct: number | null;
  toss_winner_wins_pct: number | null;
  toss_choose_field_pct: number | null;
  highest_total: number | null;
  lowest_all_out_first_innings: number | null;
}

export interface VenuePage {
  venue: VenueSummary & { first_match: string; last_match: string };
  formats: VenueFormat[];
  top_batters: {
    id: string; name: string; full_name: string | null; country: string | null; format: Format;
    bat_innings: number; runs: number; highest: number | null; bat_avg: number | null; bat_sr: number | null;
    main_format?: Format | null;
  }[];
  top_bowlers: {
    id: string; name: string; full_name: string | null; country: string | null; format: Format;
    balls_bowled: number; wickets: number; runs_conceded: number; bowl_econ: number | null;
    main_format?: Format | null;
  }[];
}

export class NotFound extends Error {}

/** What the records cover, per format, and when they were last loaded. */
export interface Coverage {
  loaded_at: string | null;
  formats: { format: Format; matches: number; first_date: string | null; last_date: string | null; players: number }[];
  venues: number;
  portraits: number;
}

export async function api<T>(path: string, params: Record<string, string | number | undefined | null> = {}): Promise<T> {
  const url = new URL(API_URL + path);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  }
  // Stats change weekly: cache for a day in production (the API remembers answers for a
  // day too), never in development. Every fetch the site's server saves is traffic the
  // API on Render's free plan doesn't have to send.
  const res = await fetch(url, { next: { revalidate: process.env.NODE_ENV === "production" ? 86400 : 0 } });
  if (res.status === 404) throw new NotFound(path);
  if (!res.ok) throw new Error(`API ${res.status} for ${url.pathname}`);
  return res.json() as Promise<T>;
}

// ---------------------------------------------------------------- formatting

export function fmt(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "–";
  return v.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function overs(balls: number): string {
  return `${Math.floor(balls / 6)}${balls % 6 ? "." + (balls % 6) : ""}`;
}

/** Full name from Wikidata when known, else Cricsheet's initials form. */
export function displayName(p: { name: string; full_name?: string | null }): string {
  return p.full_name || p.name;
}

export function span(a: number | null, b: number | null): string {
  if (!a) return "";
  return a === b || !b ? String(a) : `${a}–${b}`;
}

/** The format a player is best known for: most matches, skipping the all-T20 total. */
export function mainFormat(formats: { format: Format; matches: number }[]): Format | undefined {
  const own = formats.filter((f) => f.format !== "T20" && f.format !== "W-T20");
  const pool = own.length ? own : formats;
  return pool.sort((a, b) => b.matches - a.matches)[0]?.format;
}

/** A player's page in a format. Their main format opens at the plain address, so a link
 * there skips ?format: one address for search engines to crawl instead of two. Without
 * the main format (an older API) the link keeps ?format, as before. */
export function playerHref(id: string, format?: Format | null, main?: Format | null): string {
  return `/players/${id}${format && format !== main ? `?format=${format}` : ""}`;
}

/** Every ball one player faced from another in a format (pairs with 6+ balls). Runs off
 * the bat; outs credited to the bowler, so run outs don't count. */
export interface Meeting {
  batter_id: string;
  batter: string;
  bowler_id: string;
  bowler: string;
  format: Format;
  matches: number;
  balls: number;
  runs: number;
  outs: number;
  dots: number;
  fours: number;
  sixes: number;
  first_year: number | null;
  last_year: number | null;
  average: number | null;
  strike_rate: number | null;
  dot_pct: number;
}

export interface HeadToHead { format: Format; a_bats: Meeting | null; b_bats: Meeting | null }

export interface Rivals {
  format: Format;
  /** As a batter: bowlers who got them out most, and the ones they scored most off. */
  nemeses: Meeting[];
  feasted_on: Meeting[];
  /** As a bowler: batters they dismissed most, and the ones who scored most off them. */
  bunnies: Meeting[];
  punished_by: Meeting[];
}

/** One line of a player's numbers in their main format, for search snippets. */
export function headline(prof: PlayerProfile): string {
  const main = mainFormat(prof.formats);
  const s = prof.formats.find((f) => f.format === main);
  if (!s) return "";
  const women = prof.player.gender === "female" && main !== "WPL" ? "women's " : "";
  const bat = `${fmt(s.runs)} runs at ${s.bat_avg?.toFixed(2) ?? "–"}${s.bat_sr ? `, strike rate ${s.bat_sr.toFixed(1)}` : ""}`;
  const bowl = `${fmt(s.wickets)} wickets at ${s.bowl_avg?.toFixed(2) ?? "–"}${s.bowl_econ ? `, economy ${s.bowl_econ.toFixed(2)}` : ""}`;
  const bowler = prof.player.role === "BOWL" || (prof.player.role === "AR" && s.wickets * 20 > s.runs);
  const parts = prof.player.role === "AR" ? [bat, bowl] : bowler ? [bowl] : [bat];
  return `${parts.join("; ")} in ${fmt(s.matches)} ${women}${FORMAT_LABEL[main!]} matches`;
}
