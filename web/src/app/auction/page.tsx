import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Section } from "@/components/blocks";
import { CreateRoom, JoinRoom } from "@/components/auction/room-forms";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta({
  title: "IPL auction game: bid with friends, then play the season",
  description: "Run an IPL mega auction with friends or against AI franchises: ₹120 crore purses, squad and overseas rules, live bidding. Then take your squad through a simulated season.",
  path: "/auction",
});

const RULES = [
  ["₹120 cr", "purse per franchise"],
  ["18–25", "players per squad"],
  ["8", "overseas at most"],
] as const;

export default async function AuctionPage({ searchParams }: { searchParams: Promise<{ mode?: string; year?: string }> }) {
  const { mode, year } = await searchParams;
  return (
    <div className="space-y-14">
      <PageHeader
        kicker="IPL Auction"
        title={<>Build a squad. <span className="text-signal">Outbid the room.</span></>}
        sub="Against friends, bots or both."
      />

      <dl className="grid grid-cols-3 gap-px border-y bg-border sm:grid-cols-3">
        {RULES.map(([v, l]) => (
          <div key={l} className="bg-background px-3 py-4 sm:px-5">
            <dt className="sr-only">{l}</dt>
            <dd className="font-display text-3xl leading-none font-black tnum sm:text-4xl">{v}</dd>
            <dd className="mt-1.5 font-mono text-[11px] tracking-wide text-muted-foreground uppercase">{l}</dd>
          </div>
        ))}
      </dl>

      <div className="grid grid-cols-1 gap-14 lg:grid-cols-[1.3fr_1fr]">
        <Section n={1} title="Host a room">
          <CreateRoom initialMode={mode === "squads" || mode === "mini" ? mode : "mega"} initialYear={year === "2027" ? 2027 : 2026} />
        </Section>
        <Section n={2} title="Join with a code">
          <JoinRoom />
        </Section>
      </div>

      <p className="text-sm text-muted-foreground">
        <Link href="/methodology#auction" className="underline underline-offset-4 hover:text-signal">Where the squads and prices come from</Link>
      </p>
    </div>
  );
}
