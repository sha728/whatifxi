import { displayName, fmt, FORMAT_LABEL, FORMATS, type Format, type FormatStats, type PlayerProfile } from "@/lib/api";

const TOTALS: Format[] = ["T20", "W-T20"];  // every T20 together: overlaps the others

/** Formats both have played, in the site's order, without the all-T20 totals
 * unless that is the one asked for. */
export function sharedFormats(a: PlayerProfile, b: PlayerProfile, active?: Format): { format: Format; a: FormatStats; b: FormatStats }[] {
  return FORMATS.filter((f) => !TOTALS.includes(f) || f === active).flatMap((format) => {
    const [x, y] = [a, b].map((p) => p.formats.find((s) => s.format === format));
    return x && y ? [{ format, a: x, b: y }] : [];
  });
}

/** The format a pair's page opens on: where the one who played less still played most. */
export function sharedFormat(a: PlayerProfile, b: PlayerProfile): Format | undefined {
  const least = (r: { a: FormatStats; b: FormatStats }) => Math.min(r.a.matches, r.b.matches);
  return sharedFormats(a, b).sort((x, y) => least(y) - least(x))[0]?.format;
}

export type Kind = "bat" | "bowl";

/** What to compare them on: wickets only if both bowl for a living, else runs. */
export function kindsOf(a: PlayerProfile, b: PlayerProfile): Kind[] {
  const roles = [a.player.role, b.player.role];
  if (roles.every((r) => r === "BOWL")) return ["bowl"];
  if (roles.every((r) => r === "BOWL" || r === "AR")) return ["bat", "bowl"];
  return roles.includes("BOWL") ? ["bat", "bowl"] : ["bat"];
}

export const line = (s: FormatStats, kind: Kind) => (kind === "bat"
  ? `${fmt(s.runs)} runs at ${fmt(s.bat_avg, 2)}`
  : `${fmt(s.wickets)} wickets at ${fmt(s.bowl_avg, 2)}`);

/** "Tests: Virat Kohli 9,230 runs at 46.85, Steve Smith …", for search snippets. */
export function pairLine(a: PlayerProfile, b: PlayerProfile): string {
  const kind = kindsOf(a, b)[0];
  const main = sharedFormat(a, b);
  return sharedFormats(a, b)
    .sort((x, y) => Number(y.format === main) - Number(x.format === main)).slice(0, 1)
    .map((r) => `${FORMAT_LABEL[r.format]}: ${displayName(a.player)} ${line(r.a, kind)}, ${displayName(b.player)} ${line(r.b, kind)}.`)
    .join(" ");
}
