import { notFound } from "next/navigation";
import { profile } from "@/components/compare/view";
import { displayName, fmt, FORMAT_LABEL } from "@/lib/api";
import { kindsOf, sharedFormat, sharedFormats } from "@/lib/compare";
import { card, cardOrFallback, OG_SIZE, type Stat } from "@/lib/og";
import { pairIds } from "@/lib/pairs";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Two players compared on What If XI";

/** Both names over their runs (or wickets) and averages in the format they share most. */
export default async function Image({ params }: { params: Promise<{ pair: string }> }) {
  const pair = (await params).pair;
  return cardOrFallback("HEAD TO HEAD", () => draw(pair));
}

async function draw(pair: string) {
  const ids = pairIds(pair);
  const [a, b] = ids ? await Promise.all(ids.map(profile)) : [null, null];
  if (!a || !b) notFound();
  const main = sharedFormat(a, b);
  const row = sharedFormats(a, b).find((r) => r.format === main);
  const bat = kindsOf(a, b)[0] === "bat";
  const stats: Stat[] = !row ? [] : [row.a, row.b].flatMap((s, i) => [
    { label: bat ? "Runs" : "Wickets", value: fmt(bat ? s.runs : s.wickets), strong: i === 0 },
    { label: "Average", value: fmt(bat ? s.bat_avg : s.bowl_avg, 2) },
  ]);
  return card({
    kicker: "Head to head",
    title: `${displayName(a.player)} vs ${displayName(b.player)}`,
    foot: main ? `${FORMAT_LABEL[main]} careers`.toUpperCase() : "CAREERS",
    stats,
  });
}
