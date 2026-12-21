import { describe, expect, it } from 'vitest';
import { emailError, normalizeEmail } from './email';

describe('normalizeEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeEmail('  Anh.Nguyen@Gmail.com ')).toBe('anh.nguyen@gmail.com');
  });
});

describe('emailError', () => {
  it.each([
    ['', 'REQUIRED'],
    ['a@b', 'EMAIL_INVALID'],
    ['x'.repeat(250) + '@a.vn', 'EMAIL_TOO_LONG'],
    ['minh.tran@outlook.com', null],
  ])('%s -> %s', (input, expected) => {
    expect(emailError(input)).toBe(expected);
  });
});