import { SITE_NAME, SITE_URL } from "@/lib/site";

/** Plain-text descriptions of the site for AI agents: /llms.txt (llmstxt.org) and the
 * Markdown home page served when a request asks for text/markdown (see middleware.ts). */

export const SITE_SUMMARY =
  "Ball-by-ball cricket stats since 2001 for Tests, ODIs, T20Is, the IPL and women's cricket " +
  "(player pages, head-to-heads and ground records), plus games: draft an XI across eras, run an " +
  "IPL auction with friends and play out a simulated season.";

export const REPO_URL = "https://github.com/sha728/whatifxi";
export const ISSUES_URL = `${REPO_URL}/issues`;

const u = (path: string) => `${SITE_URL}${path}`;

const SECTIONS: { title: string; links: [string, string, string][] }[] = [
  {
    title: "Stats",
    links: [
      ["Players", u("/players"), "search and rank every player by format: runs, wickets, averages, strike rates"],
      ["Head to head", u("/compare"), "two players side by side, and batter-against-bowler matchups ball by ball"],
      ["Grounds", u("/venues"), "records, par scores and results at each ground"],
      ["How the numbers work", u("/methodology"), "data sources, coverage dates and how ratings, Impact and par are worked out"],
    ],
  },
  {
    title: "Games",
    links: [
      ["What If Lab", u("/lab"), "any batter against any bowler in a chosen situation: likely runs and the chance of a wicket"],
      ["Team v team", u("/lab/teams"), "any two sides from any years, or an all-time XI, in a best of five played ball by ball; men's cricket, and women's T20Is from 2018"],
      ["XI Builder", u("/xi"), "draft an XI from any era and play it against others in the match engine"],
      ["Today's XI", u("/xi/leaderboard"), "the daily challenge leaderboard"],
      ["Auction", u("/auction"), "host an IPL-style auction room with friends, then simulate the season"],
    ],
  },
  {
    title: "About",
    links: [
      ["About", u("/about"), "who makes the site and why"],
      ["Contact", u("/contact"), "how to report a wrong figure or get in touch"],
      ["Terms and privacy", u("/terms"), "terms of use, data licences and what is collected"],
    ],
  },
];

const list = (links: [string, string, string][]) => links.map(([t, href, what]) => `- [${t}](${href}): ${what}`).join("\n");

export function llmsTxt(): string {
  return [
    `# ${SITE_NAME}`,
    "",
    `> ${SITE_SUMMARY}`,
    "",
    "Data: Cricsheet ball-by-ball records (ODC-BY): men's Tests from December 2001, ODIs from 2002, " +
      "T20Is from 2005 and every IPL match; women's ODIs from 2007, T20Is from 2009 and every WPL match. " +
      "Names from Wikidata (CC0), player details from Wikipedia (CC BY-SA 4.0). A few older internationals " +
      "are missing, so some career totals sit below the official ones.",
    "",
    "Player pages live at /players/{id} and grounds at /venues/{id}; two players compared at /compare/{name}-vs-{name}-{id}-{id}; the full list is in the sitemap.",
    "",
    ...SECTIONS.flatMap((s) => [`## ${s.title}`, "", list(s.links), ""]),
    "## Optional",
    "",
    `- [Sitemap](${u("/sitemap.xml")}): every player and ground page, and popular comparisons`,
    `- [Source code](${REPO_URL}): the site, API and data pipeline`,
    "",
  ].join("\n");
}

export function homeMarkdown(): string {
  return [
    `# ${SITE_NAME}: cricket stats, ball by ball, and games`,
    "",
    SITE_SUMMARY,
    "",
    "## Find a player or ground",
    "",
    `Search players by name at ${u("/players?q={name}")}. Each player page shows career numbers per format, ` +
      "season by season, splits by phase and opposition, and matchups against bowlers or batters.",
    "",
    ...SECTIONS.flatMap((s) => [`## ${s.title}`, "", list(s.links), ""]),
    "## The data",
    "",
    "Ball-by-ball data from Cricsheet (ODC-BY). Names from Wikidata (CC0); player details from Wikipedia " +
      "(CC BY-SA 4.0). More detail in [llms.txt](" + u("/llms.txt") + ").",
    "",
  ].join("\n");
}
