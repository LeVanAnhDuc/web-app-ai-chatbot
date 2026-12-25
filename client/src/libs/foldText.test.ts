import { describe, expect, it } from 'vitest';
import { foldText } from './foldText';

describe('foldText', () => {
  it.each([
    ['Tra Tài Liệu', 'tra tai lieu'],
    ['Hỏi ĐÁP', 'hoi dap'],
    ['đ'.normalize('NFD') + 'á'.normalize('NFD'), 'da'],
  ])('%s -> %s', (text, expected) => {
    expect(foldText(text)).toBe(expected);
  });
});
