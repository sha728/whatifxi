import { CalendarDotIcon, ShuffleIcon, TrophyIcon } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Section } from "@/components/blocks";
import { Button } from "@/components/ui/button";
import { pageMeta } from "@/lib/site";
import { XI_COPY, XI_FORMATS } from "@/lib/xi";

export const metadata: Metadata = pageMeta({
  title: "XI Builder: draft your all-time cricket XI across eras",
  description: "Build your all-time cricket XI: spin for an era and a nation, draft real players from Tests, ODIs, T20Is or the IPL, then play a five-match series against the Greats. A new daily challenge every day.",
  path: "/xi",
});

const STEPS = [
  ["Spin", "Land on an era and a team."],
  ["Draft", "Take players from it. Eleven in all."],
  ["Play", "Five matches against the Greats."],
] as const;

export default function XIPage() {
  return (
    <div className="space-y-14">
      <PageHeader
        kicker="XI Builder"
        title={<>Take on <span className="text-signal">the Greats.</span></>}
        sub="Build an XI from any era of cricket."
      />

      <ol className="grid grid-cols-1 gap-px border-y bg-border sm:grid-cols-3">
        {STEPS.map(([t, d], i) => (
          <li key={t} className="bg-background px-4 py-5 sm:px-5">
            <div className="font-display text-5xl leading-none font-black text-signal tnum">{i + 1}</div>
            <div className="mt-2 font-mono text-xs font-semibold tracking-[0.12em] uppercase">{t}</div>
            <p className="mt-1.5 text-sm text-muted-foreground">{d}</p>
          </li>
        ))}
      </ol>

      <Section n={1} title="Pick a format">
        <div className="grid grid-cols-1 gap-px border bg-border md:grid-cols-2">
          {XI_FORMATS.map((f) => (
            <div key={f} className="flex flex-col justify-between gap-6 bg-card p-6">
              <div>
                <div className="flex items-baseline justify-between">
                  <h2 className="font-display text-5xl font-black uppercase">{XI_COPY[f].title}</h2>
                  <span className="label">draws by {XI_COPY[f].unit}</span>
                </div>
                <p className="mt-2 max-w-sm text-sm text-muted-foreground">{XI_COPY[f].blurb}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="lg">
                  <Link href={`/xi/${f}/draft?daily=1`}><CalendarDotIcon />Today&apos;s challenge</Link>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <Link href={`/xi/${f}/draft`}><ShuffleIcon />Random draw</Link>
                </Button>
                <Button asChild size="lg" variant="ghost">
                  <Link href={`/xi/leaderboard?format=${f}`}><TrophyIcon />Leaderboard</Link>
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Section>

    </div>
  );
}
