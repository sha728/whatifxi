import Link from "next/link";
import { Section } from "@/components/blocks";
import { api, type Gender } from "@/lib/api";
import { canonicalPair, type Pair } from "@/lib/pairs";

/** Links to the comparisons people look for: all of them, or one player's. Nothing for a
 * player outside that list, or if the call fails. */
export async function PopularPairs({ title, player, except, gender, limit = 12 }: {
  title: string; player?: string; except?: string; gender?: Gender; limit?: number;
}) {
  const pairs = await api<Pair[]>("/compare/popular", { player, gender, limit: limit + (except ? 1 : 0) }).catch(() => []);
  const shown = pairs.filter((p) => !except || (p.a.id !== except && p.b.id !== except)).slice(0, limit);
  if (!shown.length) return null;
  return (
    <Section title={title}>
      <ul className="grid grid-cols-1 gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map(({ a, b }) => {
          // On a player's own list they come first, however the pair is stored.
          const [x, y] = player === b.id ? [b, a] : [a, b];
          return (
            <li key={`${a.id}-${b.id}`} className="border-b">
              <Link href={canonicalPair(a, b)} className="tap block py-2.5 text-sm font-medium hover:text-signal">
                {x.name} <span className="text-muted-foreground">vs</span> {y.name}
              </Link>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
