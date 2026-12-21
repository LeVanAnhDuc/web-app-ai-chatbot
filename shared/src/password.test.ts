import { describe, expect, it } from 'vitest';
import { checkPassword, passwordError } from './password';

const email = 'minh.tran@outlook.com';

describe('passwordError', () => {
  it.each([
    ['', email, 'REQUIRED'],
    ['abc123', email, 'PASSWORD_TOO_SHORT'],
    ['a1'.repeat(65), email, 'PASSWORD_TOO_LONG'],
    ['abcdefgh', email, 'PASSWORD_NEEDS_LETTER_AND_DIGIT'],
    ['12345678', email, 'PASSWORD_NEEDS_LETTER_AND_DIGIT'],
    ['MINH.TRAN@outlook.com1', 'minh.tran@outlook.com1', 'PASSWORD_SAME_AS_EMAIL'],
    ['matkhau2026', email, null],
    ['mậtkhẩu2026', email, null],
  ])('%s -> %s', (pw, em, expected) => {
    expect(passwordError(pw, em)).toBe(expected);
  });
});

describe('checkPassword', () => {
  it('reports each rule', () => {
    expect(checkPassword('matkhau', email)).toEqual({
      minLength: false,
      maxLength: true,
      letterAndDigit: false,
      notEmail: true,
    });
  });
});