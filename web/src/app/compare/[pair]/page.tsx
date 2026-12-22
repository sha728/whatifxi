import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { pairMeta } from "@/components/compare/meta";
import { CompareView, profile, type CompareQuery } from "@/components/compare/view";
import { PageSide } from "@/components/gender-switch";
import { displayName } from "@/lib/api";
import { canonicalPair, pairIds } from "@/lib/pairs";
import { jsonLd, SITE_URL } from "@/lib/site";

type Props = { params: Promise<{ pair: string }>; searchParams: Promise<CompareQuery> };

async function load(pair: string) {
  const ids = pairIds(pair);
  if (!ids) notFound();
  const [a, b] = await Promise.all(ids.map(profile));
  if (!a || !b) notFound();
  return [a, b] as const;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [a, b] = await load((await params).pair);
  return pairMeta(a, b, true);
}

/** Two players' own page: /compare/virat-kohli-vs-steve-smith-{id}-{id}. */
export default async function PairPage({ params, searchParams }: Props) {
  const [[a, b], sp] = await Promise.all([load((await params).pair), searchParams]);
  const [x, y] = [a, b].map((p) => ({ id: p.player.id, name: displayName(p.player) }));
  return (
    <>
      <PageSide gender={a.player.gender} />
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd({
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Compare players", item: `${SITE_URL}/compare` },
          { "@type": "ListItem", position: 2, name: `${x.name} vs ${y.name}`, item: `${SITE_URL}${canonicalPair(x, y)}` },
        ],
      })} />
      <CompareView aId={x.id} bId={y.id} sp={sp} />
    </>
  );
}
