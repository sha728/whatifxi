import { api, displayName, fmt, FORMAT_LABEL, mainFormat, ROLE_LABEL, span, type PlayerProfile } from "@/lib/api";
import { card, cardOrFallback, OG_SIZE, type Stat } from "@/lib/og";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Career numbers on What If XI";

/** The player's main format, the way the top of their page shows it. */
export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  return cardOrFallback("PLAYER CAREERS", () => draw(id));
}

async function draw(id: string) {
  // Its main format is all the card needs, not every format's seasons and grounds.
  const prof = await api<PlayerProfile>(`/players/${encodeURIComponent(id)}`, { format: "main" });
  const { player } = prof;
  const main = mainFormat(prof.formats);
  const s = prof.formats.find((f) => f.format === main);
  const bowler = player.role === "BOWL" || (player.role === "AR" && !!s && s.wickets * 20 > s.runs);
  const stats: Stat[] = !s ? [] : [
    { label: "Matches", value: fmt(s.matches) },
    ...(bowler
      ? [{ label: "Wickets", value: fmt(s.wickets), strong: true }, { label: "Average", value: fmt(s.bowl_avg, 2) }, { label: "Economy", value: fmt(s.bowl_econ, 2) }]
      : [{ label: "Runs", value: fmt(s.runs), strong: true }, { label: "Average", value: fmt(s.bat_avg, 2) }, { label: "Strike rate", value: fmt(s.bat_sr, 1) }]),
  ];
  const women = player.gender === "female" && main !== "WPL" ? "Women's " : "";
  return card({
    kicker: [player.country, ROLE_LABEL[player.role], span(player.era_start, player.era_end)].filter(Boolean).join(" · "),
    title: displayName(player),
    foot: main ? `${women}${FORMAT_LABEL[main]} career`.toUpperCase() : "CAREER",
    stats,
  });
}
