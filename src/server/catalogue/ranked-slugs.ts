import { searchIndex, type SearchIndex } from "./search";

/**
 * Slugs that answer a free-text query, best first.
 *
 * Ranked matches come from the catalogue's keyword index, so a phrase such as
 * "chase unpaid invoices" finds tools that mention any of its words. Plain
 * substring matches from the database follow, so nothing the old phrase
 * search found (a partial word, or a tool newer than the cached index) is lost.
 */
export function rankedSlugs<T extends { slug: string }>(
  index: SearchIndex<T>,
  query: string,
  keep: (item: T) => boolean,
  substringSlugs: readonly string[] = []
): string[] {
  const slugs = searchIndex(index, query)
    .filter((hit) => keep(hit.item))
    .map((hit) => hit.item.slug);
  const seen = new Set(slugs);
  for (const slug of substringSlugs) {
    if (!seen.has(slug)) {
      seen.add(slug);
      slugs.push(slug);
    }
  }
  return slugs;
}

/** Puts rows back in the order of `slugs`, dropping any not listed. */
export function orderBySlugs<T extends { slug: string }>(
  rows: readonly T[],
  slugs: readonly string[]
): T[] {
  const bySlug = new Map(rows.map((row) => [row.slug, row]));
  return slugs.flatMap((slug) => {
    const row = bySlug.get(slug);
    return row ? [row] : [];
  });
}
