import type { FieldErrorCode } from './errors';

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

export interface PasswordChecks {
  minLength: boolean;
  maxLength: boolean;
  letterAndDigit: boolean;
  notEmail: boolean;
}

export function checkPassword(password: string, email: string): PasswordChecks {
  return {
    minLength: password.length >= PASSWORD_MIN,
    maxLength: password.length <= PASSWORD_MAX,
    letterAndDigit: /\p{L}/u.test(password) && /\p{Nd}/u.test(password),
    notEmail: password.trim().toLowerCase() !== email.trim().toLowerCase(),
  };
}

export function passwordError(password: string, email: string): FieldErrorCode | null {
  if (password.length === 0) return 'REQUIRED';
  const checks = checkPassword(password, email);
  if (!checks.maxLength) return 'PASSWORD_TOO_LONG';
  if (!checks.minLength) return 'PASSWORD_TOO_SHORT';
  if (!checks.letterAndDigit) return 'PASSWORD_NEEDS_LETTER_AND_DIGIT';
  if (!checks.notEmail) return 'PASSWORD_SAME_AS_EMAIL';
  return null;
}