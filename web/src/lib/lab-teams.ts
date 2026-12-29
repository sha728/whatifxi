/** What If Lab, team v team: two sides from any years play five matches (api: lab_teams.py). */
import { API_URL, genderOf, type Gender } from "@/lib/api";
import { labFormat, type LabFormat } from "@/lib/lab";
import type { Award, FullMatch, MatchSummary } from "@/lib/xi";

export interface TeamChoice { team: string; years: number[]; best: boolean }
/** ``scoring``: whether totals there run clearly above or below the format's average. */
export interface GroundChoice { id: string; name: string; city: string | null; scoring: "high" | "low" | null }
export interface LabPlayer {
  id: string; name: string; role: string;
  usual?: number;             // where they usually bat
  year?: number | null;       // rated on this year; otherwise on their whole career
}
export interface LabSide { key: string; name: string; keeper: string | null; xi: LabPlayer[] }
export interface LabSeries {
  format: LabFormat; seed: number; winner: string | null; ground: string | null; wins: [number, number];
  sides: [LabSide, LabSide]; matches: MatchSummary[]; player_of_series: Award | null;
}

export type TeamsState = { format: LabFormat; a: string; b: string; seed?: number; an?: string; bn?: string;
  /** The ground, and who bats first (otherwise the toss decides). */
  at?: string; first?: "a" | "b" };
export type TeamsQuery = Partial<Record<"format" | "g" | "a" | "b" | "seed" | "an" | "bn" | "at" | "first" | "n" | "live", string | string[]>>;

/** A side in the address: "India:2011", "India:best", "xi:<slug>" for a drafted XI,
 * or "ids:<id>,<id>@2016" for players chosen one by one ("@2016": as they were that year). */
export const sideKey = (team: string, when: string | number) => `${team}:${when}`;
export function readSide(key: string) {
  const i = key.lastIndexOf(":");
  return { team: key.slice(0, i), when: key.slice(i + 1) };
}

export const chosenKey = (xi: Pick<LabPlayer, "id" | "year">[]) => `ids:${xi.map((p) => (p.year ? `${p.id}@${p.year}` : p.id)).join(",")}`;
export const isOwn = (key: string) => key.startsWith("xi:") || key.startsWith("ids:");

/** Eleven players, as far as the address can say. */
export const isFull = (key: string) => !key.startsWith("ids:") || key.split(",").length === 11;

/** What a side is called: the name someone gave their own, or its place (as lab_teams.py names them). */
export const NAME_LENGTH = 24;
export function sideName(s: TeamsState, which: "a" | "b") {
  const key = s[which];
  if (isOwn(key)) return s[which === "a" ? "an" : "bn"] || (which === "a" ? "XI 1" : "XI 2");
  const { team, when } = readSide(key);
  return when === "best" ? team : `${team} ${when}`;
}

/** Sides people know, one tap from a series. */
export const CLASSICS: { format: LabFormat; a: string; b: string }[] = [
  { format: "ODI", a: "India:2011", b: "Australia:2003" },
  { format: "IPL", a: "Mumbai Indians:2019", b: "Chennai Super Kings:2019" },
  { format: "T20I", a: "India:2007", b: "Pakistan:2007" },
  { format: "ODI", a: "England:2019", b: "New Zealand:2019" },
  { format: "IPL", a: "Royal Challengers Bengaluru:2016", b: "Sunrisers Hyderabad:2016" },
  { format: "Test", a: "England:2005", b: "Australia:2005" },
  { format: "W-T20I", a: "Australia:2020", b: "India:2020" },
  { format: "W-T20I", a: "New Zealand:2024", b: "South Africa:2024" },
  { format: "W-T20I", a: "England:2018", b: "Australia:2018" },
  { format: "W-T20I", a: "India:2026", b: "India:2018" },
];
export const classicsFor = (g: Gender) => CLASSICS.filter((c) => genderOf(c.format) === g);

export const newSeed = () => 1 + Math.floor(Math.random() * 999_999);

const START: Record<LabFormat, [string, string]> = {
  IPL: ["Mumbai Indians:best", "Chennai Super Kings:best"],
  T20I: ["India:best", "Australia:best"],
  ODI: ["India:best", "Australia:best"],
  Test: ["India:best", "Australia:best"],
  "W-T20I": ["India:2026", "Australia:2026"],
};
export const startSides = (f: LabFormat) => START[f];

const one = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v) || undefined;

export function readTeams(q: TeamsQuery, gender: Gender = "male"): TeamsState {
  const format = labFormat(one(q.format), gender);
  const seed = Number(one(q.seed));
  const first = one(q.first);
  const a = one(q.a) ?? START[format][0];
  const name = (v?: string | string[]) => one(v)?.replace(/\s+/g, " ").trim().slice(0, NAME_LENGTH) || undefined;
  return {
    format, a, an: name(q.an), bn: name(q.bn), at: one(q.at)?.slice(0, 80), first: first === "a" || first === "b" ? first : undefined, b: one(q.b) ?? START[format].find((s) => s !== a)!,
    seed: Number.isInteger(seed) && seed >= 1 && seed <= 999_999 ? seed : undefined,
  };
}

function query(s: TeamsState) {
  const u = new URLSearchParams({ format: s.format, a: s.a, b: s.b });
  if (s.seed) u.set("seed", String(s.seed));
  if (s.at) u.set("at", s.at);
  if (s.first) u.set("first", s.first);
  // Only a side someone put together carries a name.
  if (s.an && isOwn(s.a)) u.set("an", s.an);
  if (s.bn && isOwn(s.b)) u.set("bn", s.bn);
  return u;
}
export const teamsPath = (s: TeamsState) => `/lab/teams?${query(s)}`;
export function matchPath(s: TeamsState, n: number, live = false) {
  const u = query(s);
  u.set("n", String(n));
  if (live) u.set("live", "1");
  return `/lab/teams/match?${u}`;
}

async function ask<T>(path: string): Promise<{ data?: T; error?: string }> {
  try {
    const r = await fetch(`${API_URL}${path}`, { next: { revalidate: process.env.NODE_ENV === "production" ? 86400 : 0 } });
    if (r.ok) return { data: await r.json() };
    const { detail } = await r.json().catch(() => ({}));
    return { error: r.status < 500 && typeof detail === "string" ? detail : "Couldn’t play that one. Try again in a minute." };
  } catch {
    return { error: "Couldn’t reach the match engine. Try again in a minute." };
  }
}
export const lineups = (s: TeamsState) => ask<[LabSide, LabSide]>(`/lab/teams/sides?${query({ ...s, seed: undefined })}`);
export const playSeries = (s: TeamsState) => ask<LabSeries>(`/lab/teams/series?${query(s)}`);
export function playMatch(s: TeamsState, n: number) {
  const u = query(s);
  u.set("n", String(n));
  return ask<FullMatch>(`/lab/teams/match?${u}`);
}
