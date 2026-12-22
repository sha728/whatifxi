import type { Metadata } from "next";
import { displayName, type PlayerProfile } from "@/lib/api";
import { pairLine } from "@/lib/compare";
import { canonicalPair } from "@/lib/pairs";
import { pageMeta } from "@/lib/site";

/** A pair's title and description. Formats, year ranges and the order of the two are
 * views of one page, so they all name the same address. */
export function pairMeta(a: PlayerProfile, b: PlayerProfile, ownImage = false): Metadata {
  const [x, y] = [a, b].map((p) => ({ id: p.player.id, name: displayName(p.player) }));
  return pageMeta({
    title: `${x.name} vs ${y.name}: stats comparison and head to head`,
    description: `${x.name} vs ${y.name}, side by side. ${pairLine(a, b)} Averages, strike rates, match impact and splits, ball by ball.`.replace("  ", " "),
    path: canonicalPair(x, y),
    ownImage,
  });
}
