/** Addresses of comparison pages: /compare/virat-kohli-vs-steve-smith-ba607b88-30a45b23.
 * The names are for readers and search engines; the two ids at the end are what counts. */

type Named = { id: string; name: string };
export type Pair = { a: Named; b: Named };

const slug = (name: string) =>
  name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** The pair in the order given (the page shows them that way round). */
export const pairPath = (a: Named, b: Named) => `/compare/${slug(a.name)}-vs-${slug(b.name)}-${a.id}-${b.id}`;

/** One address per pair whichever way round it was asked for: what search engines index
 * and what the site links to. */
export const canonicalPair = (a: Named, b: Named) => (a.id < b.id ? pairPath(a, b) : pairPath(b, a));

export function pairIds(path: string): [string, string] | null {
  const m = /-([0-9a-f]{8})-([0-9a-f]{8})$/.exec(path);
  return m && m[1] !== m[2] ? [m[1], m[2]] : null;
}
