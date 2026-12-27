import { PlayIcon } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { Nothing, PageHeader, Section } from "@/components/blocks";
import { LabTabs } from "@/components/lab/lab-tabs";
import { PickSides } from "@/components/lab/pick-sides";
import { LineUps } from "@/components/lab/line-ups";
import { ShareSeries } from "@/components/lab/share-series";
import { TeamsProvider } from "@/components/lab/teams-state";
import { api } from "@/lib/api";
import { siteGender } from "@/lib/gender";
import { lineups, matchPath, playSeries, readTeams, sideName, type GroundChoice, type LabSeries, type TeamChoice, type TeamsQuery, type TeamsState } from "@/lib/lab-teams";
import { cn } from "@/lib/utils";
import { pageMeta } from "@/lib/site";
import type { MatchSummary } from "@/lib/xi";

type SP = Promise<TeamsQuery>;

export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  const q = await searchParams;
  const s = readTeams(q);
  return pageMeta({
    title: s.seed ? `${sideName(s, "a")} v ${sideName(s, "b")}${s.format === "W-T20I" ? ", women’s T20I" : ""}: best of five` : "Team v team: any players, any year",
    description: "India 2011 v Australia 2003? All-time Mumbai v all-time Chennai? Pick two sides, or choose every player yourself, and play a best of five, ball by ball.",
    ...(Object.keys(q).length ? { noindex: true } : { path: "/lab/teams" }),
  });
}

export default async function LabTeamsPage({ searchParams }: { searchParams: SP }) {
  const q = await searchParams;
  const s = readTeams(q, await siteGender(typeof q.g === "string" ? q.g : undefined));
  const [{ teams, grounds }, picked, played] = await Promise.all([
    api<{ teams: TeamChoice[]; grounds: GroundChoice[] }>("/lab/teams", { format: s.format }),
    lineups(s),
    s.seed ? playSeries(s) : Promise.resolve({ data: undefined, error: undefined }),
  ]);
  return (
    <TeamsProvider state={s}>
    <div className="space-y-8">
      <PageHeader kicker="What If Lab" title={<>Pick two sides. <span className="text-signal">Any players.</span></>} className="mb-0" />
      <LabTabs active="/lab/teams" />
      <PickSides teams={teams} grounds={grounds} />
      {picked.error && <Nothing title="Hmm">{picked.error}</Nothing>}
      {played.error && !picked.error && <Nothing title="Hmm">{played.error}</Nothing>}
      {played.data && <Result r={played.data} s={s} />}
      {picked.data && <LineUps sides={picked.data} />}
      <p className="text-sm text-muted-foreground">
        A simulation, not a prediction. <Link href="/methodology#team-v-team" className="underline underline-offset-4 hover:text-signal">How it works</Link>
      </p>
    </div>
    </TeamsProvider>
  );
}

function Result({ r, s }: { r: LabSeries; s: TeamsState }) {
  const [x, y] = r.wins;
  const best = r.player_of_series;
  return (
    <div className="space-y-8">
      <section aria-label="Result" className="bg-signal px-5 py-8 text-signal-foreground sm:px-8">
        <h2 className="font-display text-5xl leading-[0.9] font-black uppercase sm:text-7xl">
          {r.winner ? <>{r.winner} win {Math.max(x, y)}–{Math.min(x, y)}</> : <>All square, {x}–{y}</>}
        </h2>
        {best && <p className="mt-4 text-sm">Star of the series: <b>{best.name}</b>, {best.figures}</p>}
        {r.ground && <p className="mt-1 text-sm">Played at {r.ground}</p>}
        <ShareSeries text={r.winner ? `${r.winner} beat ${r.sides.find((t) => t.name !== r.winner)!.name} ${Math.max(x, y)}–${Math.min(x, y)}` : `${r.sides[0].name} ${x}–${y} ${r.sides[1].name}`} />
      </section>

      <Section title="The matches">
        <ol className="divide-y border bg-card">
          {r.matches.map((m) => (
            <li key={m.match} className="flex flex-wrap items-center gap-x-4 p-4 sm:px-5">
              <span className="w-4 font-display text-3xl leading-none font-black text-muted-foreground tnum">{m.match}</span>
              <Link href={matchPath(s, m.match)} rel="nofollow" className="min-w-0 flex-1 hover:text-signal">
                <span className="block font-display text-xl leading-tight font-bold uppercase">{m.winner ?? (m.result === "tie" ? "Tied" : "Drawn")}</span>
                <span className="block text-sm text-muted-foreground">{m.winner ? m.margin : m.margin.replace(/^match drawn: /, "")}</span>
              </Link>
              <Link href={matchPath(s, m.match, true)} rel="nofollow" aria-label={`Watch match ${m.match}`}
                className="tap inline-flex h-10 shrink-0 items-center gap-1.5 border px-3 font-mono text-xs uppercase hover:border-signal hover:text-signal">
                <PlayIcon weight="fill" className="size-3" />Watch
              </Link>
              <Scores m={m} />
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}

/** Each side's total (both innings of a Test), then the best player. */
function Scores({ m }: { m: MatchSummary }) {
  const teams = [...new Set(m.scores.map((i) => i.team))];
  return (
    <div className="mt-2 basis-full space-y-0.5 pl-8 text-sm">
      {teams.map((t) => (
        <p key={t} className="flex max-w-sm justify-between gap-4">
          <span className="min-w-0 truncate">{t}</span>
          <span className={cn("shrink-0 font-mono tnum", t === m.winner && "font-bold")}>
            {m.scores.filter((i) => i.team === t).map((i) => (i.wickets === 10 ? `${i.runs}` : `${i.runs}/${i.wickets}`) + (i.declared ? "d" : "")).join(" & ")}
          </span>
        </p>
      ))}
      {m.player_of_match && <p className="pt-1 text-muted-foreground">Best: {m.player_of_match.name}, {m.player_of_match.figures}</p>}
    </div>
  );
}
