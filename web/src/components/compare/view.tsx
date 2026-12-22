import { Nothing, PageHeader } from "@/components/blocks";
import { PopularPairs } from "@/components/compare/popular-pairs";
import { Result } from "@/components/compare/result";
import { ComparePicker } from "@/components/compare-picker";
import { siteGender } from "@/lib/gender";
import {
  api, defaultFormat, displayName, FORMATS, genderOf, NotFound,
  type Comparison, type Format, type HeadToHead, type PlayerProfile, type Splits,
} from "@/lib/api";
import { sharedFormat } from "@/lib/compare";

export type CompareQuery = { g?: string; format?: string; from?: string; to?: string };

export async function profile(id?: string): Promise<PlayerProfile | null> {
  if (!id) return null;
  try {
    return await api<PlayerProfile>(`/players/${encodeURIComponent(id)}`, { format: "main" });
  } catch (e) {
    if (e instanceof NotFound) return null;
    throw e;
  }
}

/** The compare tool and its result, for /compare?a=&b= and for a pair's own page. */
export async function CompareView({ aId, bId, sp }: { aId?: string; bId?: string; sp: CompareQuery }) {
  const [pa, pb] = await Promise.all([profile(aId), profile(bId)]).catch(() => [null, null]);
  // A format in the link wins, then the one both played most, then the Men / Women switch.
  const format: Format = FORMATS.includes(sp.format as Format)
    ? (sp.format as Format) : (pa && pb && sharedFormat(pa, pb)) || defaultFormat(await siteGender(sp.g));
  const from = /^\d{4}$/.test(sp.from ?? "") ? Number(sp.from) : undefined;
  const to = /^\d{4}$/.test(sp.to ?? "") ? Number(sp.to) : undefined;

  let cmp: Comparison | null = null;
  let h2h: HeadToHead | null = null;
  let splits: [Splits, Splits] | null = null;
  let error: string | null = null;
  if (aId && bId) {
    try {
      let sa: Splits | null, sb: Splits | null;
      [cmp, h2h, sa, sb] = await Promise.all([
        api<Comparison>("/compare", { a: aId, b: bId, format, from_year: from, to_year: to }),
        api<HeadToHead>("/h2h", { a: aId, b: bId, format }),
        api<Splits>(`/players/${encodeURIComponent(aId)}/splits`, { format }).catch(() => null),
        api<Splits>(`/players/${encodeURIComponent(bId)}/splits`, { format }).catch(() => null),
      ]);
      splits = sa && sb ? [sa, sb] : null;
    } catch (e) {
      error = e instanceof NotFound ? "One of those players isn’t in the records." : "Couldn’t load that comparison.";
    }
  }
  const named = (p: PlayerProfile | null) => (p ? { id: p.player.id, name: displayName(p.player) } : null);
  const [a, b] = cmp ? cmp.players.map((p) => ({ id: p.id, name: displayName(p) })) : [named(pa), named(pb)];

  return (
    <div className="space-y-10">
      <PageHeader
        kicker="Same format · same years · percentiles vs everyone with 500+ balls"
        title={a && b ? <>{a.name} <span className="text-muted-foreground">vs</span> <span className="text-chart-2">{b.name}</span></> : "Head to head"}
      />
      <ComparePicker key={`${a?.id}-${b?.id}-${format}-${from}-${to}`} a={a} b={b} format={format} from={from} to={to} />
      {error && <Nothing title="Hmm">{error}</Nothing>}
      {!cmp && !error && <Nothing title="Pick two players">Search above, then pick a format.</Nothing>}
      {cmp && <Result cmp={cmp} h2h={h2h} splits={splits} profiles={pa && pb ? [pa, pb] : null} />}
      {a && b ? (
        <>
          <PopularPairs title={`More with ${a.name}`} player={a.id} except={b.id} />
          <PopularPairs title={`More with ${b.name}`} player={b.id} except={a.id} />
        </>
      ) : <PopularPairs title="Popular comparisons" gender={genderOf(format)} limit={36} />}
    </div>
  );
}
