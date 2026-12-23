import { describe, expect, it } from 'vitest';
import { cleanText, codePointLength, SKILL_NAME } from './settings';

describe('cleanText', () => {
  it('drops U+0000 and trims, keeping inner line breaks', () => {
    expect(cleanText(' a\u0000b\nc \n')).toBe('ab\nc');
    expect(cleanText(' \n\u0000 ')).toBe('');
  });
});

describe('codePointLength', () => {
  it('counts an emoji once', () => {
    expect(codePointLength('a😀')).toBe(2);
  });
});

describe('SKILL_NAME', () => {
  it.each([
    ['dich', true],
    ['a-1', true],
    ['a'.repeat(32), true],
    ['a'.repeat(33), false],
    ['', false],
    ['Dich', false],
    ['dịch', false],
  ])('%s -> %s', (name, ok) => {
    expect(SKILL_NAME.test(name)).toBe(ok);
  });
});
