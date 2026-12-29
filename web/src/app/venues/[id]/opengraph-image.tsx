import { api, fmt, mainFormat, FORMAT_LABEL, type VenuePage } from "@/lib/api";
import { card, cardOrFallback, OG_SIZE } from "@/lib/og";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Ground records on What If XI";

/** The ground's busiest format: what a first innings is worth and how chasing goes. */
export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const id = encodeURIComponent((await params).id);
  return cardOrFallback("GROUND RECORDS", () => draw(id));
}

async function draw(id: string) {
  const base = await api<VenuePage>(`/venues/${id}`);
  const main = mainFormat(base.formats.filter((f) => f.format !== "T20" && f.format !== "W-T20")) ?? mainFormat(base.formats);
  const cur = main ? (await api<VenuePage>(`/venues/${id}`, { format: main })).formats.find((f) => f.format === main) : undefined;
  const { name, city, matches, first_match } = base.venue;
  return card({
    kicker: [city, `since ${first_match.slice(0, 4)}`].filter(Boolean).join(" · "),
    title: name,
    foot: main ? `${FORMAT_LABEL[main]} at this ground`.toUpperCase() : "GROUND RECORDS",
    stats: [
      // The format the card is about, or every match if the ground has no numbers yet.
      { label: "Matches", value: fmt(cur?.matches ?? matches) },
      ...(cur ? [
        { label: "1st inns avg", value: fmt(cur.avg_first_innings, 0), strong: true },
        { label: "Chasing wins", value: cur.chasing_win_pct != null ? `${Math.round(cur.chasing_win_pct)}%` : "–" },
        { label: "Highest", value: fmt(cur.highest_total) },
      ] : []),
    ],
  });
}
