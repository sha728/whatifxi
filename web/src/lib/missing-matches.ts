import type { Format, PlayerProfile } from "@/lib/api";

/** Cricsheet has no men's Afghanistan matches, so every figure leaves them out. These are
 * the years each side first played Afghanistan (Wikipedia's record against other nations,
 * November 2026). A side they meet for the first time needs adding here. */
const FIRST_MET: Partial<Record<Format, Record<string, number>>> = {
  Test: { India: 2018, Bangladesh: 2019, Ireland: 2019, "West Indies": 2019, Zimbabwe: 2021, "Sri Lanka": 2024 },
  ODI: {
    Australia: 2012, Bangladesh: 2014, England: 2015, India: 2014, Ireland: 2010, "New Zealand": 2015, Pakistan: 2012,
    "South Africa": 2019, "Sri Lanka": 2014, "West Indies": 2017, Zimbabwe: 2014, Canada: 2010, "Hong Kong": 2014,
    Kenya: 2010, Netherlands: 2009, Scotland: 2009, "United Arab Emirates": 2014,
  },
  T20I: {
    Australia: 2022, Bangladesh: 2014, England: 2012, India: 2010, Ireland: 2010, "New Zealand": 2021, Pakistan: 2013,
    "South Africa": 2010, "Sri Lanka": 2016, "West Indies": 2016, Zimbabwe: 2015, Canada: 2010, "Hong Kong": 2014,
    Japan: 2026, Kenya: 2013, Namibia: 2021, Nepal: 2014, Netherlands: 2010, Oman: 2016, "Papua New Guinea": 2015,
    Qatar: 2025, Scotland: 2010, "United Arab Emirates": 2015, Uganda: 2024,
  },
};

/** Women's internationals are close to complete from this year. Before it Cricsheet lists 536
 * women's ODIs since 2002 as missing, and has 97 (checked December 2026); it doesn't list
 * T20Is, but careers that began earlier fall well short of the official counts. */
const WOMENS_FROM = 2017;
const WOMENS: Partial<Record<Format, string>> = {
  "W-ODI": "Most women's ODIs", "W-T20I": "Many women's T20Is", "W-T20": "Many women's T20Is",      // all T20 includes T20Is
};

/** A season's last year: "2009/10" is 2010. */
const endYear = (season: string) => {
  const [start, end] = season.split("/");
  return Number(start) + (end ? 1 : 0);
};

/** Which matches may be missing from the figures shown for this format, or null. We can't
 * tell who played in them, only whose side had met Afghanistan by the end of their career,
 * or which women were already playing for their country in the years with gaps.
 * `effect`: what it does to the figures; none when the format on screen is complete without
 * them (an Afghan player's IPL). */
export function missingMatches({ player, teams }: PlayerProfile, format: Format | undefined): { what: string; effect?: string } | null {
  const differ = "figures here can differ from official ones";
  if (player.gender === "female") {
    const what = format && WOMENS[format];
    const began = (teams ?? []).some((t) => (t.format === "W-ODI" || t.format === "W-T20I") && Number(t.first.slice(0, 4)) < WOMENS_FROM);
    return what && began ? { what: `${what} before ${WOMENS_FROM}`, effect: "career totals here can be well below official ones" } : null;
  }
  if (player.country === "Afghanistan") return { what: "Matches for Afghanistan", effect: format === "IPL" ? undefined : differ };
  const own = format === "T20" ? "T20I" : format;   // all T20 includes T20Is
  const met = own && FIRST_MET[own];
  if (!met) return null;
  return (teams ?? []).some((t) => t.format === own && endYear(t.last) >= met[t.team]) ? { what: `${own}s against Afghanistan`, effect: differ } : null;
}
