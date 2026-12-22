import { ArrowRightIcon, GavelIcon, MagnifyingGlassIcon } from "@phosphor-icons/react/ssr";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import Link from "next/link";
import { Section } from "@/components/blocks";
import { EngineShowcase, type Showcase } from "@/components/engine-showcase";
import { GamesDock } from "@/components/games-dock";
import { JoinRoom } from "@/components/auction/room-forms";
import { QuickPlay } from "@/components/quick-play";
import { SearchTrigger } from "@/components/search-palette";
import { type Board, Scoreboard } from "@/components/scoreboard";
import { Button } from "@/components/ui/button";
import {
  api, displayName, fmt, type Format, type Gender, type SearchResult, type VenueSummary,
} from "@/lib/api";
import { ISSUES_URL, REPO_URL, SITE_SUMMARY } from "@/lib/agent-docs";
import { jsonLd, pageMeta, SITE_ALT_NAMES, SITE_NAME, SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  ...pageMeta({
    title: "What If XI — cricket stats, ball by ball, and games",
    description:
      "Ball-by-ball cricket stats since 2001 for Tests, ODIs, T20Is, the IPL and women's cricket: player pages, " +
      "head-to-heads and ground records. Then draft an XI across eras, run an IPL auction or play a season.",
    path: "/",
  }),
  // The home page's title stands alone, without the "— What If XI" suffix.
  title: { absolute: "What If XI — cricket stats, ball by ball, and games" },
};

// Render on request rather than at build time, so building (CI, deploys) never needs
// a live API. API responses are still cached for an hour in production (lib/api.ts).
export const dynamic = "force-dynamic";

// A few fixed starting points; ids are Cricsheet register ids.
const QUICK = [
  { href: "/players/ba607b88", label: "Virat Kohli" },
  { href: "/players/462411b3", label: "Jasprit Bumrah" },
  { href: "/players/5f547c8b?format=IPL", label: "Rashid Khan" },
  { href: "/venues/wankhede-stadium", label: "Wankhede" },
  { href: "/venues/lord-s", label: "Lord’s" },
];
const MATCHUPS = [
  { href: "/compare/steve-smith-vs-virat-kohli-30a45b23-ba607b88?format=Test", a: "Kohli", b: "Smith", f: "Tests" },
  { href: "/compare/joe-root-vs-kane-williamson-a343262c-d027ba9f?format=Test", a: "Root", b: "Williamson", f: "Tests" },
  { href: "/compare/jasprit-bumrah-vs-rashid-khan-462411b3-5f547c8b?format=IPL", a: "Bumrah", b: "Rashid", f: "IPL" },
  { href: "/compare/rohit-sharma-vs-virat-kohli-740742ef-ba607b88?format=IPL", a: "Kohli", b: "Rohit", f: "IPL" },
];

// What each game asks of you, in three short steps. Numbers follow the rules in the
// API (xi/service.py, auction/rules.json, season/).
const HOW = [
  { kicker: "XI Builder", title: "Draft across eras", art: "xi", href: "/xi", cta: "Draft an XI",
    line: "One XI from any era, against the all-time Greats.",
    steps: [
      "Spin: each lands on an era and a nation, or an IPL franchise.",
      "Take up to four from a spin. Eleven spins fill your XI.",
      "Play five matches against the all-time Greats.",
    ],
    note: "Today's XI: the same draw for everyone, with a leaderboard." },
  { kicker: "Auction", title: "Outbid the room", art: "auction", href: "/auction", cta: "Host an auction",
    line: "A squad against friends, bots or both, on real IPL rules.",
    steps: [
      "Host a mega auction, or replay the real 2026 or 2027 one. Friends join by code.",
      "Bid live for 18 to 25 players, eight overseas at most.",
      "Take your squad into a full season.",
    ] },
  { kicker: "Season", title: "Skip to the season", art: "season", href: "/auction?mode=squads", cta: "Play a season",
    line: "No auction: a real 2026 squad straight into the league.",
    steps: [
      "Pick a franchise and its real 2026 squad.",
      "Name your XI, captain and Impact Player.",
      "Play the league and playoffs, live or skipped.",
    ] },
];

// How hosting works, for the "Play with friends" band.
const STEPS = [
  "Pick an auction or skip straight to the season.",
  "Share the six-letter code. No accounts, no sign-up.",
  "Everyone takes a franchise; bots run the rest.",
];

export default async function Home() {
  // The scoreboard follows the Men / Women switch (its cookie); the rest stays men's for now.
  const gender: Gender = (await cookies()).get("gully_g")?.value === "w" ? "female" : "male";
  const [iplRuns, iplWkts, testRuns, testWkts, grounds] = await Promise.all([
    api<SearchResult>("/players", { format: "IPL", sort: "runs", limit: 5 }),
    api<SearchResult>("/players", { format: "IPL", sort: "wickets", limit: 5 }),
    api<SearchResult>("/players", { format: "Test", sort: "runs", limit: 5 }),
    api<SearchResult>("/players", { format: "Test", sort: "wickets", limit: 5 }),
    api<VenueSummary[]>("/venues", { limit: 6 }),
  ]);
  // A real close finish for the match-engine section; the section stands without it.
  const showcase = await api<Showcase>("/xi/showcase").catch(() => null);
  const boards = await scoreboards(gender, { IPL: [iplRuns, iplWkts], Test: [testRuns, testWkts] });

  return (
    <div className="space-y-16">
      {/* Who runs the site, the site and its search (so a search engine can offer a search box
          under the result), the games, and the data behind it all: for search engines and agents. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd({
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "Organization",
            "@id": `${SITE_URL}/#org`,
            name: SITE_NAME,
            alternateName: SITE_ALT_NAMES,
            url: `${SITE_URL}/`,
            logo: `${SITE_URL}/icons/icon-512.png`,
            description: SITE_SUMMARY,
            sameAs: [REPO_URL],
            contactPoint: { "@type": "ContactPoint", contactType: "customer support", url: ISSUES_URL, availableLanguage: "en" },
          },
          {
            "@type": "WebSite",
            "@id": `${SITE_URL}/#site`,
            name: SITE_NAME,
            // Other ways people write the name, so a search for any of them finds the site.
            alternateName: SITE_ALT_NAMES,
            url: `${SITE_URL}/`,
            publisher: { "@id": `${SITE_URL}/#org` },
            potentialAction: {
              "@type": "SearchAction",
              target: { "@type": "EntryPoint", urlTemplate: `${SITE_URL}/players?q={search_term_string}` },
              "query-input": "required name=search_term_string",
            },
          },
          ...HOW.map((g) => ({
            "@type": "WebApplication",
            name: `${SITE_NAME} ${g.kicker}`,
            url: `${SITE_URL}${g.href}`,
            applicationCategory: "GameApplication",
            operatingSystem: "Any (web browser)",
            offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
            publisher: { "@id": `${SITE_URL}/#org` },
          })),
          {
            "@type": "Dataset",
            name: "Ball-by-ball cricket statistics",
            description: "Career, season and matchup statistics counted from every recorded delivery of men's Tests (from Dec 2001), ODIs, T20Is and the IPL, and women's ODIs, T20Is and the WPL.",
            url: `${SITE_URL}/methodology`,
            creator: { "@id": `${SITE_URL}/#org` },
            isBasedOn: "https://cricsheet.org/",
            license: "https://opendatacommons.org/licenses/by/1-0/",
            isAccessibleForFree: true,
          },
        ],
      })} />
      {/* Hero */}
      <section className="-mt-8 grid grid-cols-1 gap-10 pt-10 lg:grid-cols-[1.25fr_1fr] lg:items-start">
        <div>
          <div className="label mb-4">Stats and games · men&apos;s and women&apos;s cricket · every ball since 2001</div>
          <h1 className="font-display text-[clamp(3rem,8.5vw,7rem)] leading-[0.84] font-black tracking-tight whitespace-nowrap uppercase">
            Every ball.<br />
            Look it up.<br />
            <span className="text-signal">Then play it.</span>
          </h1>
          <p className="mt-6 max-w-xl text-[1.0625rem] leading-relaxed text-foreground/85">
            Ten million deliveries turned into player pages, head-to-heads and ground records.
            Then a match engine: draft an XI, run an IPL auction or take a real squad through a
            season, alone or with friends.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Button asChild size="lg" variant="outline" className="h-11 font-mono uppercase">
              <Link href="/players"><MagnifyingGlassIcon />Explore the stats</Link>
            </Button>
            <QuickPlay />
          </div>
          <div className="mt-8 max-w-xl">
            <SearchTrigger size="lg" />
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 font-mono text-xs">
            <span className="text-muted-foreground">Try</span>
            {QUICK.map((q) => (
              <Link key={q.href} href={q.href} className="underline decoration-signal/50 underline-offset-4 hover:decoration-signal">
                {q.label}
              </Link>
            ))}
          </div>
        </div>

        <Scoreboard key={gender} boards={boards} />
      </section>

      {/* How each game plays: the dock at the bottom is the quick way in, this says what you'd be doing */}
      <Section n={1} title="How the games work">
        <div className="grid grid-cols-1 gap-px border bg-border lg:grid-cols-3">
          {HOW.map((g) => (
            <article key={g.title} className="flex flex-col gap-5 bg-card p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="label">{g.kicker}</div>
                  <h3 className="mt-1 font-display text-3xl leading-none font-black uppercase">{g.title}</h3>
                  <p className="mt-2 text-sm text-muted-foreground">{g.line}</p>
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element -- small fixed-size render */}
                <img src={`/art/games/${g.art}.webp`} alt="" width={96} height={96} className="-mt-2 -mr-2 size-24 shrink-0" />
              </div>
              <ol className="space-y-2.5">
                {g.steps.map((step, i) => (
                  <li key={i} className="flex gap-3 text-sm">
                    <span className="grid size-5 shrink-0 place-items-center bg-foreground font-mono text-[10px] font-bold text-background">{i + 1}</span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
              {g.note && <p className="border-l-2 border-signal pl-3 text-xs text-muted-foreground">{g.note}</p>}
              {/* Pinned to the bottom so the three buttons line up whatever the copy above. */}
              <Button asChild size="lg" variant="outline" className="mt-auto h-11 w-full font-mono uppercase sm:w-fit">
                <Link href={g.href}>{g.cta}<ArrowRightIcon /></Link>
              </Button>
            </article>
          ))}
        </div>
      </Section>

      <EngineShowcase n={2} show={showcase} />

      {/* Head-to-head band */}
      <section className="relative -mx-4 overflow-hidden bg-signal px-4 py-10 text-signal-foreground sm:-mx-6 sm:px-6">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_1.4fr] lg:items-center">
          <div>
            <div className="font-mono text-xs tracking-widest uppercase opacity-80">Head to head</div>
            <h2 className="mt-2 font-display text-6xl leading-[0.85] font-black uppercase sm:text-7xl">Settle it.</h2>
            <p className="mt-3 max-w-sm text-sm opacity-90">
              Any two players, one format, any span of years, ranked against everyone with 500+ balls.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-px bg-signal-foreground/20 sm:grid-cols-2">
            {MATCHUPS.map((m) => (
              <Link key={m.href} href={m.href} className="group flex items-center justify-between bg-signal px-4 py-4 hover:bg-[color-mix(in_oklch,var(--signal),black_12%)]">
                <span className="font-display text-2xl font-extrabold whitespace-nowrap uppercase xl:text-3xl">
                  {m.a} <span className="opacity-60">v</span> {m.b}
                </span>
                <span className="flex items-center gap-2 font-mono text-[11px] uppercase opacity-80">
                  {m.f}<ArrowRightIcon className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>
      {/* With friends */}
      <section className="grid grid-cols-1 gap-10 border-y py-10 lg:grid-cols-[1fr_1.6fr] lg:items-center">
        <div>
          <div className="label mb-2"><span className="text-signal">03</span> · Play with friends</div>
          <h2 className="font-display text-5xl leading-[0.9] font-black uppercase sm:text-6xl">One code.<br />Ten franchises.</h2>
          <p className="mt-4 max-w-sm text-sm text-muted-foreground">
            Auctions and seasons are rooms. Share the code and everyone runs their own team; whatever&apos;s
            left goes to bots that bid and pick by need. Every match is played ball by ball.
          </p>
          <div className="mt-6">
            <QuickPlay label="Play a season alone" variant="outline" />
          </div>
        </div>
        {/* The two ways into a room: start one, or join a friend's with the code. */}
        <div className="grid grid-cols-1 gap-px border bg-border sm:grid-cols-2">
          <div className="flex flex-col gap-5 bg-card p-6">
            <div>
              <div className="label">Start one</div>
              <h3 className="mt-1 font-display text-3xl leading-none font-black uppercase">Create a room</h3>
            </div>
            <ol className="flex-1 space-y-2.5">
              {STEPS.map((step, i) => (
                <li key={i} className="flex gap-3 text-sm">
                  <span className="grid size-5 shrink-0 place-items-center bg-foreground font-mono text-[10px] font-bold text-background">{i + 1}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <Button asChild size="lg" className="h-11 w-full font-mono uppercase sm:w-fit">
              <Link href="/auction"><GavelIcon weight="fill" />Create room</Link>
            </Button>
          </div>
          <div className="flex flex-col gap-5 bg-card p-6">
            <div>
              <div className="label">Got a code?</div>
              <h3 className="mt-1 font-display text-3xl leading-none font-black uppercase">Join a room</h3>
            </div>
            <JoinRoom />
          </div>
        </div>
      </section>

      {/* The one list the scoreboard doesn't cover */}
      <Section n={4} title="Busiest grounds">
        <ol className="grid grid-cols-1 gap-px border bg-border sm:grid-cols-2 lg:grid-cols-5">
          {grounds.slice(0, 5).map((v, i) => (
            <li key={v.id} className="bg-card">
              <Link href={`/venues/${v.id}`} className="group flex h-full items-baseline gap-3 p-4 transition-colors hover:bg-accent lg:flex-col lg:gap-1">
                <span className="w-5 font-display text-xl font-bold text-muted-foreground tnum">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-sm leading-snug font-medium text-balance group-hover:text-signal" title={v.name}>{v.name}</span>
                  <span className="label normal-case tracking-normal">{v.city}</span>
                </span>
                <span className="font-mono text-sm tnum">{fmt(v.matches)}<span className="ml-1 text-[10px] text-muted-foreground">matches</span></span>
              </Link>
            </li>
          ))}
        </ol>
        <Link href="/venues" className="mt-3 inline-flex items-center gap-1 font-mono text-xs text-muted-foreground hover:text-foreground">
          All grounds <ArrowRightIcon className="size-3" />
        </Link>
      </Section>

      <GamesDock />
    </div>
  );
}

// The records the scoreboard works through, per side, and where each one's data starts.
const BOARDS: Record<Gender, [Format, "runs" | "wickets"][]> = {
  male: [["IPL", "runs"], ["IPL", "wickets"], ["Test", "runs"], ["Test", "wickets"], ["ODI", "runs"], ["T20I", "runs"]],
  female: [["WPL", "runs"], ["WPL", "wickets"], ["W-ODI", "runs"], ["W-ODI", "wickets"], ["W-T20I", "runs"], ["W-T20I", "wickets"]],
};
const SINCE: Partial<Record<Format, number>> = {
  Test: 2001, ODI: 2002, T20I: 2005, IPL: 2008, WPL: 2023, "W-ODI": 2007, "W-T20I": 2009,
};
const LABEL: Partial<Record<Format, string>> = { Test: "Test", "W-ODI": "ODI", "W-T20I": "T20I" };

/** Top five for each record, formatted for the board. Lists the page already
    fetched are reused; a record whose call fails is left out. */
async function scoreboards(gender: Gender, have: Partial<Record<Format, [SearchResult, SearchResult]>>): Promise<Board[]> {
  const lists = await Promise.all(BOARDS[gender].map(([format, sort]) =>
    have[format]?.[sort === "runs" ? 0 : 1]
      ?? api<SearchResult>("/players", { format, sort, limit: 5 }).catch(() => null)));
  return BOARDS[gender].flatMap(([format, sort], n) => {
    const [top, ...rest] = lists[n]?.items ?? [];
    if (!top) return [];
    const runs = sort === "runs";
    const q = `?format=${encodeURIComponent(format)}`;
    return [{
      key: `${format}-${sort}`,
      title: `${LABEL[format] ?? format} · most ${sort}`,
      since: `since ${SINCE[format] ?? ""}`,
      href: `/players/${top.id}${q}`,
      more: `/players${q}&sort=${sort}`,
      value: fmt(runs ? top.runs : top.wickets),
      name: displayName(top),
      stats: runs
        ? [["Mat", fmt(top.format_matches)], ["Avg", fmt(top.bat_avg, 2)], ["SR", fmt(top.bat_sr, 1)]]
        : [["Mat", fmt(top.format_matches)], ["Per match", fmt(top.wickets && top.format_matches ? top.wickets / top.format_matches : null, 2)], ["Econ", fmt(top.bowl_econ, 2)]],
      rest: rest.slice(0, 4).map((p) => ({
        id: p.id, href: `/players/${p.id}${q}`, name: displayName(p), value: fmt(runs ? p.runs : p.wickets),
      })),
    }];
  });
}

