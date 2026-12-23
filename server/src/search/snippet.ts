import { normalizeCodePoint } from './normalize.js';

/** UTF-16 range `[start, end)` in the original text. */
export type Range = [number, number];

interface Occurrence {
  term: number;
  start: number;
  end: number;
}

/**
 * The normalised text plus, for each of its UTF-16 units, where the original letter starts
 * and ends. A dropped combining mark extends the letter before it, so a match in
 * decomposed text still covers the accent.
 */
function normalizeWithMap(text: string) {
  let out = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0;
  for (const char of text) {
    const next = at + char.length;
    const norm = normalizeCodePoint(char);
    if (norm === '') {
      const letter = starts.at(-1);
      for (let i = ends.length - 1; i >= 0 && starts[i] === letter; i--) {
        ends[i] = next;
      }
    }
    for (let i = 0; i < norm.length; i++) {
      starts.push(at);
      ends.push(next);
    }
    out += norm;
    at = next;
  }
  return { out, starts, ends };
}

/** Every occurrence of every term, by position. */
function occurrences(text: string, terms: string[]): Occurrence[] {
  const { out, starts, ends } = normalizeWithMap(text);
  const found: Occurrence[] = [];
  terms.forEach((value, term) => {
    if (value === '') return;
    let i = out.indexOf(value);
    while (i !== -1) {
      found.push({
        term,
        start: starts[i]!,
        end: ends[i + value.length - 1]!,
      });
      i = out.indexOf(value, i + 1);
    }
  });
  return found.sort((a, b) => a.start - b.start || a.end - b.end);
}

function merge(found: Occurrence[]): Range[] {
  const ranges: Range[] = [];
  for (const { start, end } of found) {
    const last = ranges.at(-1);
    if (last && start < last[1]) last[1] = Math.max(last[1], end);
    else ranges.push([start, end]);
  }
  return ranges;
}

/** Where the terms are in `text`: sorted ranges, overlaps merged. */
export function findMatches(text: string, terms: string[]): Range[] {
  return merge(occurrences(text, terms));
}

/** The span to show: the one holding the most distinct terms, the first of them on a tie. */
function bestSpan(found: Occurrence[], terms: number, size: number): Range {
  let best: Range = [0, 0];
  let bestCount = 0;
  for (let i = 0; i < found.length && bestCount < terms; i++) {
    const { start } = found[i]!;
    const seen = new Set<number>();
    let end = start;
    for (let j = i; j < found.length && seen.size < terms; j++) {
      const o = found[j]!;
      if (o.start >= start + size) break;
      if (o.end > start + size || seen.has(o.term)) continue;
      seen.add(o.term);
      end = Math.max(end, o.end);
    }
    if (seen.size > bestCount) {
      bestCount = seen.size;
      best = [start, end];
    }
  }
  return best;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Text kept before the first match. Short: a phone row shows about 70 characters. */
const LEAD = 24;

/** How far a cut may move to land on a space instead of inside a word. */
const WORD_SLACK = 12;

/**
 * About `size` characters of `text` around its matches, whitespace collapsed and `…` where
 * something was cut. Cuts fall between whole visible characters. `matches` index into the
 * returned text.
 */
export function makeSnippet(
  text: string,
  terms: string[],
  size = 120,
): { text: string; matches: Range[] } {
  const flat = text.trim().replace(/\s+/g, ' ');
  const found = occurrences(flat, terms);
  if (flat.length <= size) return { text: flat, matches: merge(found) };

  const [from, to] = bestSpan(found, terms.length, size);
  // A little context before the matches, less when they need the whole window.
  let start = Math.max(0, from - Math.min(LEAD, size - (to - from)));
  let end = Math.min(flat.length, start + size);

  const segments = graphemes.segment(flat);
  if (start > 0) {
    const space = flat.indexOf(' ', start);
    if (space !== -1 && space < from && space - start <= WORD_SLACK) {
      start = space + 1;
    } else {
      const at = segments.containing(start)!;
      // Inwards, so the snippet stays short, but never past the first match.
      if (at.index < start) {
        start = Math.min(from, at.index + at.segment.length);
      }
    }
  }
  if (end < flat.length) {
    const space = flat.lastIndexOf(' ', end);
    if (space >= to && space > start && end - space <= WORD_SLACK) end = space;
    else end = Math.max(to, segments.containing(end)!.index);
  }

  const lead = start > 0 ? '…' : '';
  const shift = lead.length - start;
  const inside = found.filter((o) => o.start >= start && o.end <= end);
  return {
    text: lead + flat.slice(start, end) + (end < flat.length ? '…' : ''),
    matches: merge(inside).map(([a, b]) => [a + shift, b + shift]),
  };
}
