const COMBINING = /[\u0300-\u036f]/g;
/** A query longer than this is matched on its first words only (design §6). */
const MAX_TERMS = 8;

/** Vietnamese and the rest of Latin sit below this; larger scripts are not worth caching. */
const CACHE_LIMIT = 0x2000;
const cache = new Map<string, string>();

/**
 * One code point as it is searched: no accent, `đ` as `d`, lower case. Working per code
 * point (not on the whole string) is what lets a match be mapped back to the original text.
 */
export function normalizeCodePoint(char: string): string {
  const code = char.codePointAt(0)!;
  if (code < 0x80) return char.toLowerCase();
  const known = cache.get(char);
  if (known !== undefined) return known;
  const out = char
    .normalize('NFD')
    .replace(COMBINING, '')
    .toLowerCase()
    .replaceAll('đ', 'd');
  if (code < CACHE_LIMIT) cache.set(char, out);
  return out;
}

/**
 * The searchable copy of a text. Stored columns and queries both go through here, so
 * they always agree; the `add_search` migration repeats the same steps in SQL.
 */
export function normalizeSearch(text: string): string {
  let out = '';
  for (const char of text) out += normalizeCodePoint(char);
  return out;
}

/** The distinct words of a query, normalised. */
export function searchTerms(q: string): string[] {
  const words = normalizeSearch(q).split(/\s+/).filter(Boolean);
  return [...new Set(words)].slice(0, MAX_TERMS);
}
