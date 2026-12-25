import { describe, expect, it } from 'vitest';
import { normalizeSearch, searchTerms } from './normalize.js';

describe('normalizeSearch', () => {
  it('drops accents, maps đ to d and lower-cases', () => {
    expect(normalizeSearch('Cấu hình Đường ĐI')).toBe('cau hinh duong di');
    expect(normalizeSearch('Ưu tiên ở Huế')).toBe('uu tien o hue');
  });

  it('gives the same result for composed and decomposed text', () => {
    const text = 'Cấu hình ESLint cho dự án Đường sắt';
    expect(normalizeSearch(text.normalize('NFD'))).toBe(
      normalizeSearch(text.normalize('NFC')),
    );
  });

  it('keeps wildcards, digits, emoji and other scripts', () => {
    expect(normalizeSearch('100% a_b 👍 日本')).toBe('100% a_b 👍 日本');
  });
});

describe('searchTerms', () => {
  it('normalises, splits on any whitespace and drops duplicates', () => {
    expect(searchTerms('  Cau  cau HINH ')).toEqual(['cau', 'hinh']);
    expect(searchTerms('Cấu\thình\u00a0react')).toEqual([
      'cau',
      'hinh',
      'react',
    ]);
  });

  it('keeps at most 8 words', () => {
    expect(searchTerms('a b c d e f g h i j')).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
      'f',
      'g',
      'h',
    ]);
  });

  it('is empty when only accents are left', () => {
    expect(searchTerms('\u0301\u0301')).toEqual([]);
  });
});
