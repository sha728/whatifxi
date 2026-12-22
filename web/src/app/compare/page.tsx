import type { Metadata } from "next";
import { CompareView, profile, type CompareQuery } from "@/components/compare/view";
import { pairMeta } from "@/components/compare/meta";
import { pageMeta } from "@/lib/site";

type SP = Promise<CompareQuery & { a?: string; b?: string }>;

// Two players named: the same page as the pair's own address, which is the one for
// search engines. No pair: the tool itself.
export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  const sp = await searchParams;
  const [a, b] = await Promise.all([profile(sp.a), profile(sp.b)]).catch(() => [null, null]);
  return a && b && a.player.id !== b.player.id ? pairMeta(a, b) : pageMeta({
    title: "Compare two cricketers: head to head stats",
    description: "Put any two players side by side: careers, seasons, phases, against pace and spin, and every ball one bowled to the other.",
    path: "/compare",
  });
}

export default async function ComparePage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  return <CompareView aId={sp.a} bId={sp.b} sp={sp} />;
}
