import type { Metadata } from "next";
import { CompareView, profile, type CompareQuery } from "@/components/compare/view";
import { pairMeta } from "@/components/compare/meta";
import { pageMeta } from "@/lib/site";

type SP = Promise<CompareQuery & { a?: string; b?: string }>;

// Two players named: the same page as the pair's own address, which is the one for
// search engines. No pair: the tool itself. The tool half filled in (one player picked,
// as every player page's Compare button opens it, or only a format) stays out of search:
// Google was crawling and indexing hundreds of these, all titled like the empty tool
// (Search Console, Dec 24), and that crawling came out of the pages that should be found.
export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  const sp = await searchParams;
  const [a, b] = await Promise.all([profile(sp.a), profile(sp.b)]).catch(() => [null, null]);
  if (a && b && a.player.id !== b.player.id) return pairMeta(a, b);
  const tool = {
    title: "Compare two cricketers: head to head stats",
    description: "Put any two players side by side: careers, seasons, phases, against pace and spin, and every ball one bowled to the other.",
  };
  return Object.keys(sp).length ? pageMeta({ ...tool, noindex: true }) : pageMeta({ ...tool, path: "/compare" });
}

export default async function ComparePage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  return <CompareView aId={sp.a} bId={sp.b} sp={sp} />;
}
