import { describe, expect, it } from 'vitest';
import { TITLE_MAX, makeTitle } from './chat';

describe('makeTitle', () => {
  it('trims and collapses whitespace', () => {
    expect(makeTitle('  Giải   thích\nuseEffect ')).toBe('Giải thích useEffect');
  });

  it('keeps a title of exactly TITLE_MAX characters whole', () => {
    expect(makeTitle('a'.repeat(TITLE_MAX))).toBe('a'.repeat(TITLE_MAX));
  });

  it('cuts a 61-char input to 60 chars plus an ellipsis', () => {
    expect(makeTitle('a'.repeat(61))).toBe(`${'a'.repeat(60)}…`);
  });

  it('never cuts inside a combined grapheme', () => {
    // 'ệ' decomposed = e + U+0323 + U+0302 (3 code units, 1 grapheme)
    const decomposed = 'e\u0323\u0302';
    const input = 'a'.repeat(59) + decomposed + 'bcd';
    const title = makeTitle(input);
    expect(title).toBe(`${'a'.repeat(59)}${decomposed}…`);
    expect([...new Intl.Segmenter().segment(title.slice(0, -1))].length).toBe(60);
  });
});
