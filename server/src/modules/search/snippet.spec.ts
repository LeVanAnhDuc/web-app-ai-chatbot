import { describe, expect, it } from 'vitest';
import { findMatches, makeSnippet } from './snippet.js';

const cut = (text: string, ranges: [number, number][]) =>
  ranges.map(([a, b]) => text.slice(a, b).normalize('NFC'));

describe('findMatches', () => {
  it.each(['NFC', 'NFD'])('covers whole visible letters in %s text', (form) => {
    const text = 'Cấu hình React'.normalize(form);
    expect(cut(text, findMatches(text, ['cau']))).toEqual(['Cấu']);
    expect(cut(text, findMatches(text, ['hinh', 'react']))).toEqual([
      'hình',
      'React',
    ]);
    // The accent of the last matched letter belongs to the match.
    expect(cut(text, findMatches(text, ['ca']))).toEqual(['Cấ']);
  });

  it('merges overlapping matches and sorts them', () => {
    expect(findMatches('Dùng react', ['act', 'react', 'dung'])).toEqual([
      [0, 4],
      [5, 10],
    ]);
  });

  it('finds every occurrence, and nothing for no terms', () => {
    expect(findMatches('đi Đi di', ['di'])).toEqual([
      [0, 2],
      [3, 5],
      [6, 8],
    ]);
    expect(findMatches('abc', [])).toEqual([]);
  });

  it('indexes UTF-16 units after an emoji', () => {
    expect(findMatches('👍 cấu', ['cau'])).toEqual([[3, 6]]);
  });
});

describe('makeSnippet', () => {
  it('returns a short text whole, whitespace collapsed', () => {
    expect(makeSnippet('  Cấu   hình\n\nReact ', ['react'])).toEqual({
      text: 'Cấu hình React',
      matches: [[9, 14]],
    });
  });

  it('shows a match far inside a long message', () => {
    const text = `${'lorem '.repeat(2500)}Cấu hình ${'ipsum '.repeat(900)}`;
    const s = makeSnippet(text, ['cau', 'hinh']);
    expect(cut(s.text, s.matches)).toEqual(['Cấu', 'hình']);
    expect(s.text.startsWith('…')).toBe(true);
    expect(s.text.endsWith('…')).toBe(true);
    expect(s.text.length).toBeLessThanOrEqual(122);
  });

  it.each([
    ['in the middle', 'y '.repeat(200)],
    ['at the end', ''],
  ])(
    'puts a match %s near the start, for two-line rows on phones',
    (_n, tail) => {
      const s = makeSnippet(`${'x '.repeat(200)}Cấu hình ${tail}`, [
        'cau',
        'hinh',
      ]);
      expect(cut(s.text, s.matches)).toEqual(['Cấu', 'hình']);
      expect(s.matches[0]![0]).toBeLessThanOrEqual(25);
      expect(s.matches[0]![0]).toBeGreaterThan(5);
    },
  );

  it('prefers the window with the most distinct words', () => {
    const text = `react react react ${'x '.repeat(200)}cấu hình cho react ${'y '.repeat(200)}`;
    const s = makeSnippet(text, ['cau', 'react']);
    expect(cut(s.text, s.matches)).toEqual(['cấu', 'react']);
  });

  it('starts at the beginning when nothing matches', () => {
    const s = makeSnippet('một hai ba '.repeat(40), ['zzz']);
    expect(s.text.startsWith('một hai')).toBe(true);
    expect(s.text.endsWith('…')).toBe(true);
    expect(s.matches).toEqual([]);
  });

  it.each([
    ['emoji', '👍🏽'],
    ['joined emoji', '👩‍💻'],
    ['decomposed letters', 'ấ'.normalize('NFD')],
  ])('never cuts %s in half', (_name, unit) => {
    // Every alignment of the cut against the unit.
    for (let pad = 0; pad < 8; pad++) {
      const text = `${unit.repeat(80)}${'z'.repeat(pad)}key${unit.repeat(80)}`;
      const s = makeSnippet(text, ['key']);
      const rest = s.text
        .replaceAll('…', '')
        .replaceAll(unit, '')
        .replace('key', '')
        .replace(/z+/, '');
      expect(rest).toBe('');
      expect(cut(s.text, s.matches)).toEqual(['key']);
    }
  });
});
