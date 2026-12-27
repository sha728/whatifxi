/** What If Lab: batter v bowler in a scenario the visitor sets (api: lab.py). */

import { genderOf, type Gender } from "@/lib/api";

/** Women's cricket: T20Is only for now, the one format with enough matches to rate players on. */
export const LAB_FORMATS = ["IPL", "T20I", "ODI", "Test", "W-T20I"] as const;
export type LabFormat = (typeof LAB_FORMATS)[number];
export const labFormats = (g: Gender) => LAB_FORMATS.filter((f) => genderOf(f) === g);
/** The format a link asks for; without one, the first on that side of the Men / Women switch. */
export function labFormat(asked: string | undefined, g: Gender): LabFormat {
  return LAB_FORMATS.find((f) => f === asked) ?? labFormats(g)[0];
}

export interface DuelFigures {
  runs: number; runs_low: number; runs_high: number; balls: number;
  strike_rate: number; out_pct: number; dot_pct: number; boundary_pct: number;
}
export interface LabPlayer { id: string; name: string; balls: number; thin: boolean }
export interface Duel {
  format: LabFormat; phase: string; batter_state: string; intent: string; ground: string; balls: number;
  batter: LabPlayer; bowler: LabPlayer;
  figures: DuelFigures;
  average: DuelFigures;
  stages: { phase: string; figures: DuelFigures }[];
  outcomes: string[];
  odds: { ball: number; p: number[] }[];
  wicket_kinds: Record<string, number>;
}

type Option = { value: string; label: string; hint?: string };

const LIMITED: Record<string, [string, string][]> = {
  T20: [["PP", "Overs 1–6"], ["middle", "Overs 7–15"], ["death", "Overs 16–20"]],
  ODI: [["PP", "Overs 1–10"], ["middle", "Overs 11–40"], ["death", "Overs 41–50"]],
  Test: [["PP", "Overs 1–15"], ["middle", "Overs 16–80"], ["death", "After 80 overs"]],
};
const STAGE_NAME: Record<string, string> = { PP: "Powerplay", middle: "Middle overs", death: "Death overs" };
const TEST_NAME: Record<string, string> = { PP: "New ball", middle: "Middle overs", death: "Late innings" };

/** The choices for each part of the scenario; the ones for `stage` and `balls` follow the format. */
export function choices(format: LabFormat): Record<Knob, Option[]> {
  const kind = format === "ODI" || format === "Test" ? format : "T20";
  const names = format === "Test" ? TEST_NAME : STAGE_NAME;
  return {
    stage: LIMITED[kind].map(([value, hint]) => ({ value, label: names[value], hint })),
    in: [
      { value: "new", label: "Just in", hint: "First ball faced" },
      { value: "in", label: "Got a start", hint: "15 balls faced" },
      { value: "set", label: "Well set", hint: "30 balls faced" },
    ],
    intent: [
      { value: "safe", label: "Playing safe" },
      { value: "normal", label: "Normal" },
      { value: "attack", label: "Attacking" },
    ],
    ground: [
      { value: "big", label: "Big ground", hint: "Boundaries are harder" },
      { value: "normal", label: "Average" },
      { value: "small", label: "Small ground", hint: "Boundaries are easier" },
    ],
    // A T20 bowler gets four overs at most.
    balls: [6, 12, 24, ...(kind === "T20" ? [] : [60])].map((n) => ({ value: String(n), label: n === 6 ? "1 over" : `${n / 6} overs` })),
  };
}

export const KNOBS = ["stage", "in", "intent", "ground", "balls"] as const;
export type Knob = (typeof KNOBS)[number];
export const KNOB_LABEL: Record<Knob, string> = {
  stage: "Stage of the innings", in: "Batter is", intent: "Batter’s approach", ground: "Ground", balls: "They face off for",
};
const START: Record<Knob, string> = { stage: "middle", in: "new", intent: "normal", ground: "normal", balls: "12" };

export type LabState = { bat?: string; bowl?: string; format: LabFormat } & Record<Knob, string>;
export type LabQuery = Partial<Record<"bat" | "bowl" | "format" | "g" | Knob, string | string[]>>;

/** What a link asks for; anything missing or unknown falls back to the starting scenario. */
export function readLab(q: LabQuery, gender: Gender = "male"): LabState {
  const one = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v) || undefined;
  const format = labFormat(one(q.format), gender);
  const allowed = choices(format);
  const knobs = Object.fromEntries(KNOBS.map((k) => {
    const v = one(q[k]);
    return [k, allowed[k].some((o) => o.value === v) ? v! : START[k]];
  })) as Record<Knob, string>;
  return { bat: one(q.bat), bowl: one(q.bowl), format, ...knobs };
}

/** The Lab's address for a state; choices left at their start stay out of it. */
export function labPath(s: LabState): string {
  // Always with its format: an address without one follows the visitor's Men / Women switch.
  const u = new URLSearchParams({ format: s.format });
  if (s.bat) u.set("bat", s.bat);
  if (s.bowl) u.set("bowl", s.bowl);
  const now = readLab(s);          // a stage or length the format doesn't have goes back to the start
  for (const k of KNOBS) if (now[k] !== START[k]) u.set(k, now[k]);
  return `/lab?${u}`;
}
