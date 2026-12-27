import type { Metadata } from "next";
import Link from "next/link";
import { Nothing, PageHeader, Section } from "@/components/blocks";
import { PAR_NOTE } from "@/components/matchups";
import { ImpactNote } from "@/components/splits";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, fmt, FORMAT_LABEL, type Coverage } from "@/lib/api";
import { pageMeta } from "@/lib/site";

// Render on request rather than at build time (as the home page does): waiting for the API
// to wake made builds time out. Its answer is still cached for an hour (lib/api.ts).
export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMeta({
  title: "How the numbers work: sources, coverage and methods",
  description: "Where What If XI's cricket statistics come from, which matches they cover and when they were last updated, and how rankings, Wins added, Impact, par and the match engine are worked out.",
  path: "/methodology",
});

const ORDER = ["Test", "ODI", "T20I", "IPL", "T20", "W-ODI", "W-T20I", "WPL", "W-T20"];
const day = (d: string | null) => d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "–";

const P = ({ children }: { children: React.ReactNode }) => <p className="max-w-3xl text-[0.9375rem] leading-relaxed text-foreground/85">{children}</p>;

export default async function Methodology() {
  const about = await api<Coverage>("/meta/coverage").catch(() => null);
  const rows = (about?.formats ?? []).sort((a, b) => ORDER.indexOf(a.format) - ORDER.indexOf(b.format));
  let n = 0;
  return (
    <div className="space-y-14">
      <PageHeader
        kicker="Methodology"
        title="How the numbers work"
        sub={about?.loaded_at ? <>Records last loaded <span className="text-foreground">{day(about.loaded_at)}</span>. Every figure on the site is counted from the same ball-by-ball data.</> : "Every figure on the site is counted from the same ball-by-ball data."}
      />

      <Section n={++n} title="Where the numbers come from">
        <div className="space-y-4">
          <P>
            Every delivery comes from <a className="underline underline-offset-4 hover:text-signal" href="https://cricsheet.org" target="_blank" rel="noopener noreferrer">Cricsheet</a>&apos;s
            open ball-by-ball records. Careers, seasons, phases, matchups, grounds and head-to-heads are all counted from those balls, so they always agree with each other.
            Where Cricsheet has no record of a match, it isn&apos;t counted: careers can sit below official totals, most often for players who started before 2001.
          </P>
          <P>
            One whole team is missing, Afghanistan: Cricsheet has none of their men&apos;s matches, in any format. Runs and wickets against them are missing from
            everyone&apos;s figures (Virat Kohli&apos;s 122 not out at the 2022 Asia Cup, for one), and Afghanistan&apos;s own players show none of their matches for the country.
            Player pages say so where it can matter.
          </P>
          <P>
            Women&apos;s internationals are close to complete from 2017, but most ODIs and many T20Is before then are missing. Mithali Raj, for one, played 232 ODIs, and far
            fewer are counted here. The WPL is complete. Pages of players who began before 2017 say so.
          </P>
          <P>
            Full names, Wikipedia links, nationality for uncapped players, batting hands and bowling styles come from Wikidata and Wikipedia.
            {about && about.portraits > 0 && <> Photos ({fmt(about.portraits)} players) are freely licensed images on Wikimedia Commons, loaded from Commons and shown with their author and licence.</>}
          </P>
        </div>
      </Section>

      <Section n={++n} title="Coverage" aside={about?.loaded_at ? `As of ${day(about.loaded_at)}` : undefined}>
        {rows.length ? (
          <div className="border-y">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="label h-9">Format</TableHead>
                  <TableHead className="label h-9 text-right">Matches</TableHead>
                  <TableHead className="label h-9 text-right">Players</TableHead>
                  <TableHead className="label h-9 text-right">First match</TableHead>
                  <TableHead className="label h-9 text-right">Latest match</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="font-mono tnum">
                {rows.map((r) => (
                  <TableRow key={r.format}>
                    <TableCell className="font-sans font-medium">{r.format.startsWith("W-") || r.format === "WPL" ? `Women's ${FORMAT_LABEL[r.format]}` : FORMAT_LABEL[r.format]}</TableCell>
                    <TableCell className="text-right font-semibold">{fmt(r.matches)}</TableCell>
                    <TableCell className="text-right">{fmt(r.players)}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{day(r.first_date)}</TableCell>
                    <TableCell className="text-right">{day(r.last_date)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : <Nothing title="Coverage not loaded yet">It appears after the next data refresh.</Nothing>}
        <p className="mt-3 font-mono text-[11px] text-muted-foreground">
          All T20 includes T20Is, the IPL and every domestic T20 league Cricsheet holds{about ? `. ${fmt(about.venues)} grounds in all.` : "."} Super overs are left out of every figure.
        </p>
      </Section>

      <Section n={++n} title="Where a player ranks">
        <P>
          &quot;Top 4%&quot; means better than 96% of qualified players in that format, over their whole careers. To qualify, a player needs a minimum number of balls
          faced or bowled, shown above each list; below it, a figure is shown but not ranked. For economy and balls per wicket, lower is better and the ranking accounts for that.
        </P>
      </Section>

      <Section n={++n} title="Wins added and Impact">
        <ImpactNote className="mt-0 space-y-3 text-[0.9375rem] text-foreground/85" />
      </Section>

      <Section n={++n} title="Against par">
        <P>{PAR_NOTE}</P>
      </Section>

      <Section n={++n} title="Scouting notes">
        <P>
          The notes on player pages are written by fixed rules from the figures on the same page, not by a person: a strength is a top-20% ranking, a weakness a bottom-20% one;
          a matchup counts when runs differ from par by 10% or more over 120 balls or more; bowled and LBW together in 35% of 20 or more dismissals marks a batter to attack at the stumps.
          Specialists are scouted in their own suit; all-rounders in both.
        </P>
      </Section>

      <Section id="engine" n={++n} title="The match engine">
        <div className="space-y-4">
          <P>
            The XI Builder, auction and season games play every match a ball at a time. Each player&apos;s batting and bowling, phase by phase, comes from the balls they
            actually faced and bowled, measured against the league they played in. Pace or spin, left- or right-hander, how they usually get out and how batters get set the
            longer they stay in all shape each delivery, and a chase presses when the rate climbs. The same seed replays the same match.
          </P>
          <P>
            Tests run on a newer engine: two innings each, declarations, follow-on and weather. Legends from before 2001 are rated on their career records, with strike
            rates estimated where none was recorded.
          </P>
          <P>Wins added, Impact and the rankings above describe careers only: they never feed the match engine.</P>
        </div>
      </Section>

      <Section id="lab" n={++n} title="What If Lab: batter v bowler">
        <P>
          The odds come from each player&apos;s whole ball-by-ball record in that kind of cricket, including how the batter does against pace or spin and the bowler against
          left- or right-handers. Women&apos;s T20Is have ratings and scoring rates of their own, from women&apos;s cricket alone. Their own past meetings aren&apos;t used, because most pairs have met for too few balls to say much. It is a simulation, not a prediction.
        </P>
      </Section>

      <Section id="team-v-team" n={++n} title="What If Lab: team v team">
        <div className="space-y-4">
        <P>
          A year&apos;s side is drawn from that year&apos;s regulars, weighing how often they played and how good they were; a season across two years counts mostly in the second.
          &quot;All-time&quot; does the same over everyone with enough matches for the team, and starts where our records do: Tests from December 2001, ODIs from 2002, T20Is from 2005,
          the IPL from 2008. Swap anyone, or choose all eleven: there are no rules on
          roles, and they bat where you put them. Every match is played on the match engine.
        </P>
        <P>
          In a year&apos;s side, players are rated as they were that year: their career record, moved by how that year compared with it (all T20 cricket for the IPL and T20Is).
          One year is a small sample, so it only moves a player part of the way, and less for averages than for scoring rates. Anyone who hardly played that year,
          and every all-time side, goes on whole careers. A ground makes boundaries easier or harder for both sides, by how its first-innings totals compare with the average.
        </P>
        <P>
          For women the Lab plays T20Is only, between ten leading sides from 2018 on: too many earlier matches, and too many ODIs, are missing from the ball-by-ball records.
          Tuned on 186 real matches from 2024 to 2026, it plays them out within 2% of their average total and picks the winner about 7 times in 10.
        </P>
        </div>
      </Section>

      <Section id="auction" n={++n} title="Auction squads and prices">
        <div className="space-y-4">
          <P>
            Real auctions: squads, purses, sets and results from Wikipedia&apos;s record of the 16 December 2025 (IPL 2026) and 16 December 2026 (IPL 2027) auctions (CC BY-SA 4.0).
            Three 2027 sales are corrected from{" "}
            <a className="underline underline-offset-4 hover:text-signal" href="https://www.wisden.com/series/ipl-2027/cricket-news/ipl-2027-auction-full-list-players-sold-final-bid-price">Wisden&apos;s list</a>.
            Purses are the cap (₹125 cr, then ₹130 cr) minus the retained salaries listed there.
          </P>
          <P>
            Fair prices are a stats estimate, not real auction history: recent T20 form, scored against others in the same role, plus IPL and international experience, scaled to
            the money in the room. Bots bid up to what a player is worth to them: more when their squad is short of that role, more when they hold a lot of money per open slot.
          </P>
        </div>
      </Section>

      <Section n={++n} title="Spotted something wrong?">
        <P>
          Every player and ground page has a &quot;Report a data issue&quot; link at the bottom. Reports are read by hand and fixed at the source,
          so a correction shows up after the next data refresh. Reports carry no names or email addresses.
          Browse <Link href="/players" className="underline underline-offset-4 hover:text-signal">players</Link> or <Link href="/venues" className="underline underline-offset-4 hover:text-signal">grounds</Link>.
        </P>
      </Section>
    </div>
  );
}
