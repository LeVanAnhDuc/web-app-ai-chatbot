import type { FieldErrorCode } from './errors';

export const EMAIL_MAX = 254;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function emailError(normalized: string): FieldErrorCode | null {
  if (normalized.length === 0) return 'REQUIRED';
  if (normalized.length > EMAIL_MAX) return 'EMAIL_TOO_LONG';
  if (!EMAIL_PATTERN.test(normalized)) return 'EMAIL_INVALID';
  return null;
}