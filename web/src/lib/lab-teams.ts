/** What If Lab, team v team: two sides from any years play five matches (api: lab_teams.py). */
import { API_URL } from "@/lib/api";
import { LAB_FORMATS, type LabFormat } from "@/lib/lab";
import type { Award, FullMatch, MatchSummary } from "@/lib/xi";

export interface TeamChoice { team: string; years: number[]; best: boolean }
export interface LabSide { key: string; name: string; keeper: string | null; xi: { id: string; name: string; role: string; usual?: number }[] }
export interface LabSeries {
  format: LabFormat; seed: number; winner: string | null; wins: [number, number];
  sides: [LabSide, LabSide]; matches: MatchSummary[]; player_of_series: Award | null;
}

export type TeamsState = { format: LabFormat; a: string; b: string; seed?: number; an?: string; bn?: string };
export type TeamsQuery = Partial<Record<"format" | "a" | "b" | "seed" | "an" | "bn" | "n" | "live", string | string[]>>;

/** A side in the address: "India:2011", "India:best", "xi:<slug>" for a drafted XI,
 * or "ids:<id>,<id>" for players chosen one by one. */
export const sideKey = (team: string, when: string | number) => `${team}:${when}`;
export function readSide(key: string) {
  const i = key.lastIndexOf(":");
  return { team: key.slice(0, i), when: key.slice(i + 1) };
}

export const chosenKey = (ids: string[]) => `ids:${ids.join(",")}`;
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

const START: Record<LabFormat, [string, string]> = {
  IPL: ["Mumbai Indians:best", "Chennai Super Kings:best"],
  T20I: ["India:best", "Australia:best"],
  ODI: ["India:best", "Australia:best"],
  Test: ["India:best", "Australia:best"],
};
export const startSides = (f: LabFormat) => START[f];

const one = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v) || undefined;

export function readTeams(q: TeamsQuery): TeamsState {
  const f = one(q.format);
  const format = (LAB_FORMATS as readonly string[]).includes(f ?? "") ? (f as LabFormat) : "IPL";
  const seed = Number(one(q.seed));
  const a = one(q.a) ?? START[format][0];
  const name = (v?: string | string[]) => one(v)?.replace(/\s+/g, " ").trim().slice(0, NAME_LENGTH) || undefined;
  return {
    format, a, an: name(q.an), bn: name(q.bn), b: one(q.b) ?? START[format].find((s) => s !== a)!,
    seed: Number.isInteger(seed) && seed >= 1 && seed <= 999_999 ? seed : undefined,
  };
}

function query(s: TeamsState) {
  const u = new URLSearchParams({ format: s.format, a: s.a, b: s.b });
  if (s.seed) u.set("seed", String(s.seed));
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
    const r = await fetch(`${API_URL}${path}`, { next: { revalidate: process.env.NODE_ENV === "production" ? 3600 : 0 } });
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
