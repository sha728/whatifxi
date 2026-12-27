import type { MetadataRoute } from "next";
import { api } from "@/lib/api";
import { canonicalPair, type Pair } from "@/lib/pairs";
import { SITE_URL } from "@/lib/site";

// Built when it's asked for, not at build time: the player and ground list comes from the
// API, which can take a minute to wake on its free plan, and waiting for it made builds
// time out (Dec 14). The API answer itself is cached for an hour (lib/api.ts).
export const dynamic = "force-dynamic";

type Listing = { players: { id: string; last_year: number | null }[]; venues: string[]; comparisons?: Pair[] };

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Next writes <loc> as given, without escaping: a bare "&" in a query string makes
  // the whole file invalid XML, so it goes in as "&amp;".
  const url = (path: string) => `${SITE_URL}${path}`.replace(/&/g, "&amp;");
  // The fixed pages change with the data, which refreshes about weekly: stamp them with
  // the day this sitemap was served.
  const lastModified = new Date();
  const pages: MetadataRoute.Sitemap = [
    { url: url("/"), lastModified, changeFrequency: "daily", priority: 1 },
    { url: url("/players"), changeFrequency: "weekly", priority: 0.9 },
    { url: url("/venues"), changeFrequency: "weekly", priority: 0.7 },
    { url: url("/compare"), changeFrequency: "monthly", priority: 0.6 },
    { url: url("/methodology"), changeFrequency: "monthly", priority: 0.4 },
    { url: url("/lab"), changeFrequency: "monthly", priority: 0.8 },
    { url: url("/lab/teams"), changeFrequency: "monthly", priority: 0.8 },
    { url: url("/xi"), changeFrequency: "monthly", priority: 0.8 },
    { url: url("/xi/leaderboard"), changeFrequency: "daily", priority: 0.5 },
    { url: url("/auction"), changeFrequency: "monthly", priority: 0.8 },
    { url: url("/about"), changeFrequency: "yearly", priority: 0.3 },
    { url: url("/contact"), changeFrequency: "yearly", priority: 0.3 },
    { url: url("/terms"), changeFrequency: "yearly", priority: 0.2 },
    ...["IPL", "Test", "ODI", "T20I", "WPL"].flatMap((f) => [
      { url: url(`/players?format=${f}&sort=runs${f === "WPL" ? "&g=w" : ""}`), changeFrequency: "weekly" as const, priority: 0.6 },
      { url: url(`/players?format=${f}&sort=wickets${f === "WPL" ? "&g=w" : ""}`), changeFrequency: "weekly" as const, priority: 0.6 },
    ]),
  ];
  // Players with ten or more matches (thinner pages stay reachable, just not put
  // forward), every ground and the comparisons people look for. If the API is asleep, the fixed pages still go out.
  // A crawler gives up on a slow sitemap, so a sleeping API gets 40 s, then the fixed pages go out alone.
  const list = await Promise.race([
    api<Listing>("/sitemap").catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 40_000)),
  ]);
  if (!list) return pages;
  const year = new Date().getFullYear();
  return [
    ...pages,
    ...(list.comparisons ?? []).map(({ a, b }) => ({ url: url(canonicalPair(a, b)), changeFrequency: "weekly" as const, priority: 0.7 })),
    ...list.players.map((p) => ({
      url: url(`/players/${p.id}`),
      changeFrequency: (p.last_year && p.last_year >= year - 1 ? "weekly" : "yearly") as "weekly" | "yearly",
      priority: 0.7,
    })),
    ...list.venues.map((v) => ({ url: url(`/venues/${v}`), changeFrequency: "monthly" as const, priority: 0.5 })),
  ];
}
