import type { Metadata } from "next";
import Link from "next/link";
import { Nothing, PageHeader, Scoreboard, Section } from "@/components/blocks";
import { MeetingCard } from "@/components/head-to-head";
import { BowlIt } from "@/components/lab/bowl-it";
import { LabTabs } from "@/components/lab/lab-tabs";
import { Scenario } from "@/components/lab/scenario";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { API_URL, api, displayName, fmt, FORMAT_LABEL, genderOf, type HeadToHead, type PlayerProfile } from "@/lib/api";
import { siteGender } from "@/lib/gender";
import { choices, labPath, readLab, type Duel, type LabFormat, type LabQuery, type LabState } from "@/lib/lab";
import { pageMeta } from "@/lib/site";
import { cn } from "@/lib/utils";

type SP = Promise<LabQuery>;

const TITLE = "What If Lab: any batter against any bowler";
const DESCRIPTION = "Pick a batter, a bowler and the situation: format, stage of the innings, how set the batter is. " +
  "See the likely runs and the chance of a wicket, from ball-by-ball records, then play it out.";

// One page for search engines; the endless scenarios behind it stay out of the index.
export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  return pageMeta({ title: TITLE, description: DESCRIPTION, ...(Object.keys(await searchParams).length ? { noindex: true } : { path: "/lab" }) });
}

const TRY: (LabQuery & { format: LabFormat; label: string })[] = [
  { bat: "ba607b88", bowl: "462411b3", format: "IPL", stage: "death", in: "set", label: "Kohli, well set, v Bumrah at the death" },
  { bat: "30a45b23", bowl: "462411b3", format: "Test", stage: "PP", balls: "60", label: "Smith v Bumrah with the new ball" },
  { bat: "4a8a2e3b", bowl: "5f547c8b", format: "IPL", stage: "death", intent: "attack", label: "Dhoni attacking Rashid at the death" },
  { bat: "5d2eda89", bowl: "17608a6f", format: "W-T20I", stage: "PP", label: "Mandhana v Schutt in the powerplay" },
  { bat: "321644de", bowl: "cdb82f1c", format: "W-T20I", stage: "middle", in: "in", label: "Healy, off to a start, v Ecclestone" },
  { bat: "53cd8da6", bowl: "7673c908", format: "W-T20I", stage: "death", intent: "attack", label: "Harmanpreet attacking Amelia Kerr at the death" },
];

async function player(id?: string) {
  if (!id) return null;
  const p = await api<PlayerProfile>(`/players/${encodeURIComponent(id)}`, { format: "main" }).catch(() => null);
  return p && { id: p.player.id, name: displayName(p.player) };
}

async function ask(s: LabState): Promise<{ duel?: Duel; error?: string }> {
  const q = new URLSearchParams({
    batter: s.bat!, bowler: s.bowl!, format: s.format, phase: s.stage, batter_state: s.in, intent: s.intent, ground: s.ground, balls: s.balls,
  });
  try {
    const r = await fetch(`${API_URL}/lab/duel?${q}`, { next: { revalidate: process.env.NODE_ENV === "production" ? 86400 : 0 } });
    if (r.ok) return { duel: await r.json() };
    const { detail } = await r.json().catch(() => ({}));
    if (r.status === 404) return { error: "One of those players isn’t in the records." };
    return { error: r.status === 422 && typeof detail === "string" ? detail : "Couldn’t work that one out. Try again in a minute." };
  } catch {
    return { error: "Couldn’t reach the match engine. Try again in a minute." };
  }
}

export default async function LabPage({ searchParams }: { searchParams: SP }) {
  const q = await searchParams;
  const s = readLab(q, await siteGender(typeof q.g === "string" ? q.g : undefined));
  const both = Boolean(s.bat && s.bowl);
  const [batter, bowler, { duel, error }, met] = await Promise.all([
    player(s.bat), player(s.bowl),
    both ? ask(s) : Promise.resolve({ duel: undefined, error: undefined }),
    both ? api<HeadToHead>("/h2h", { a: s.bat, b: s.bowl, format: s.format }).catch(() => null) : null,
  ]);
  return (
    <div className="space-y-8">
      <PageHeader
        kicker="What If Lab"
        title={duel ? <>{duel.batter.name} <span className="text-muted-foreground">v</span> <span className="text-chart-2">{duel.bowler.name}</span></>
          : <>What if they <span className="text-signal">met?</span></>}
        className="mb-0"
      />
      <LabTabs active="/lab" />
      <Scenario state={s} batter={batter} bowler={bowler} />
      {error && <Nothing title="Hmm">{error}</Nothing>}
      {!both && (
        <Section title="Or start with one of these">
          <ul className="grid grid-cols-1 gap-px border bg-border md:grid-cols-3">
            {TRY.filter((t) => genderOf(t.format) === genderOf(s.format)).map(({ label, ...q }) => (
              <li key={label} className="bg-card">
                {/* nofollow: search engines needn't walk through every scenario */}
                <Link href={labPath(readLab(q))} rel="nofollow" className="block h-full p-4 text-sm font-medium hover:text-signal sm:p-5">{label}</Link>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {duel && <Result duel={duel} met={met} s={s} />}
    </div>
  );
}

function Result({ duel, met, s }: { duel: Duel; met: HeadToHead | null; s: LabState }) {
  const { figures: f, average: avg, batter, bowler } = duel;
  const stages = choices(duel.format).stage;
  const thin = [batter.thin && `${batter.name} has faced only ${fmt(batter.balls)}`, bowler.thin && `${bowler.name} has bowled only ${fmt(bowler.balls)}`]
    .filter(Boolean).join(" and ");
  return (
    <>
      <Section n={1} title="What would happen" aside={`${duel.balls} balls, or until out`}>
        <Scoreboard items={[
          { label: "Chance of a wicket", value: `${fmt(f.out_pct)}%`, emphasis: true, hint: `average ${fmt(avg.out_pct)}%`,
            help: `In 100 goes at this, ${bowler.name} gets ${batter.name} out about ${fmt(f.out_pct)} times. Run outs aren’t counted.` },
          { label: "Likely runs", value: fmt(f.runs, 1), hint: `average ${fmt(avg.runs, 1)}`,
            help: `The average over every way it could go. Half the time it lands between ${f.runs_low} and ${f.runs_high}.` },
          { label: "Strike rate", value: fmt(f.strike_rate), hint: `average ${fmt(avg.strike_rate)}`, help: "Runs per 100 balls faced" },
          { label: "Fours and sixes", value: `${fmt(f.boundary_pct)}%`, hint: `average ${fmt(avg.boundary_pct)}%`, help: "Share of balls hit for four or six" },
        ]} />
        {thin && (
          <p className="mt-3 text-sm text-muted-foreground">
            Take this one lightly: {thin} balls in this kind of cricket on record, so the figures lean on an average player’s.
          </p>
        )}
      </Section>

      <Section n={2} title="Play it out" aside="a different result each time">
        <BowlIt key={JSON.stringify(s)} duel={duel} />
      </Section>

      <Section n={3} title="What if it were another stage?" aside="everything else the same">
        <div className="border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Stage</TableHead>
                <TableHead className="text-right">Wicket</TableHead>
                <TableHead className="text-right">Runs</TableHead>
                <TableHead className="text-right">Strike rate</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="font-mono text-sm tnum">
              {duel.stages.map((x) => {
                const name = stages.find((o) => o.value === x.phase)!;
                return (
                  <TableRow key={x.phase} className={cn(x.phase === duel.phase && "bg-signal/10")}>
                    <TableCell className="font-sans">
                      <Link href={labPath({ ...s, stage: x.phase })} scroll={false} rel="nofollow" className="font-medium hover:text-signal">{name.label}</Link>
                      <span className="ml-2 hidden text-xs text-muted-foreground sm:inline">{name.hint}</span>
                    </TableCell>
                    <TableCell className="text-right">{fmt(x.figures.out_pct)}%</TableCell>
                    <TableCell className="text-right">{fmt(x.figures.runs, 1)}</TableCell>
                    <TableCell className="text-right">{fmt(x.figures.strike_rate)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </Section>

      <Section n={4} title="When they really met" aside={`${FORMAT_LABEL[duel.format]} · career`}>
        {met?.a_bats ? <MeetingCard m={met.a_bats} batter={batter.name} bowler={bowler.name} tone="a" />
          : <Nothing title="No real record">
              {met ? `Hardly a ball between them in ${FORMAT_LABEL[duel.format]} cricket. That’s what the Lab is for.` : "Couldn’t load their real record just now."}
            </Nothing>}
      </Section>

      <p className="text-sm text-muted-foreground">
        A simulation, not a prediction. <Link href="/methodology#lab" className="underline underline-offset-4 hover:text-signal">How it works</Link>
      </p>
    </>
  );
}
