import { describe, expect, it } from 'vitest';
import { SEARCH_QUERY_MAX, TITLE_MAX, cleanSearchQuery, isPickable, makeTitle, partsText } from './chat';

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

  it('stays within 100 code points for ZWJ emoji, cutting whole graphemes', () => {
    const family = '👨‍👩‍👧‍👦';
    const title = makeTitle(family.repeat(60));
    expect(title.endsWith('…')).toBe(true);
    expect([...title].length).toBeLessThanOrEqual(100);
    const body = title.slice(0, -1);
    expect(body.length).toBeGreaterThan(0);
    expect(body).toBe(family.repeat(body.length / family.length));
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

describe('cleanSearchQuery', () => {
  it('trims and collapses whitespace', () => {
    expect(cleanSearchQuery('  cau   hinh ')).toBe('cau hinh');
  });

  it('is null when too short, too long or only spaces', () => {
    for (const q of ['', '     ', ' a ', 'á'.normalize('NFD'), 'a'.repeat(SEARCH_QUERY_MAX + 1)]) {
      expect(cleanSearchQuery(q)).toBeNull();
    }
    expect(cleanSearchQuery('ab')).toBe('ab');
    expect(cleanSearchQuery('a'.repeat(SEARCH_QUERY_MAX))).toHaveLength(SEARCH_QUERY_MAX);
  });
});

describe('isPickable', () => {
  it('needs text and an answer that did not fail', () => {
    expect(isPickable({ status: 'complete', text: 'a' })).toBe(true);
    expect(isPickable({ status: 'stopped', text: 'a' })).toBe(true);
    expect(isPickable({ status: 'error', text: 'a' })).toBe(false);
    expect(isPickable({ status: 'complete', text: '' })).toBe(false);
    expect(isPickable({ status: 'stopped', text: '' })).toBe(false);
  });
});

describe('partsText', () => {
  const text = (t: string) => ({ type: 'text', text: t });

  it('joins neighbouring texts as they are', () => {
    expect(partsText([text('a'), text('b')])).toBe('ab');
  });

  it('puts a blank line between texts that a tool or a step separates', () => {
    expect(
      partsText([
        { type: 'step-start' },
        text('a'),
        { type: 'dynamic-tool' },
        { type: 'step-start' },
        text('b'),
      ]),
    ).toBe('a\n\nb');
  });

  it('puts none before the first or after the last text, nor around an empty one', () => {
    const tool = { type: 'dynamic-tool' };
    expect(partsText([tool, text('a'), tool, text(''), tool])).toBe('a');
    expect(partsText([tool])).toBe('');
    expect(partsText([])).toBe('');
  });

  it('reads no other part, even one that has a text', () => {
    expect(partsText([{ type: 'reasoning', text: 'x' }, text('a')])).toBe('a');
  });
});
