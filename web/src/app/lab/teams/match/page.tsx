import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Nothing } from "@/components/blocks";
import { FORMAT_LABEL } from "@/lib/api";
import { matchPath, playMatch, readTeams, teamsPath, type TeamsQuery } from "@/lib/lab-teams";
import { PRIVATE } from "@/lib/site";
import { LabMatch } from "@/components/lab/lab-match";

export const metadata: Metadata = { title: "Team v team: the match", ...PRIVATE };

export default async function LabMatchPage({ searchParams }: { searchParams: Promise<TeamsQuery> }) {
  const q = await searchParams;
  const s = readTeams(q);
  const n = Number(q.n);
  if (!s.seed || !Number.isInteger(n) || n < 1 || n > 5) notFound();
  const { data, error } = await playMatch(s, n);
  return (
    <div>
      <Link href={teamsPath(s)} rel="nofollow" className="label hover:text-foreground">← The series</Link>
      {error && <Nothing title="Hmm">{error}</Nothing>}
      {data && <LabMatch key={`${n}${q.live ?? ""}`} match={data} format={s.format} live={!!q.live} kicker={`Match ${n} of 5 · ${FORMAT_LABEL[s.format]}`}
        next={n < 5 ? matchPath(s, n + 1, true) : undefined} />}
    </div>
  );
}
