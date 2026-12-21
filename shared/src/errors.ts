export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'AUTH_EMAIL_TAKEN',
  'AUTH_INVALID_CREDENTIALS',
  'AUTH_REFRESH_INVALID',
  'UNAUTHENTICATED',
  'RATE_LIMITED',
  'FORBIDDEN_ORIGIN',
  'NOT_FOUND',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const FIELD_ERROR_CODES = [
  'REQUIRED',
  'EMAIL_INVALID',
  'EMAIL_TOO_LONG',
  'PASSWORD_TOO_SHORT',
  'PASSWORD_TOO_LONG',
  'PASSWORD_NEEDS_LETTER_AND_DIGIT',
  'PASSWORD_SAME_AS_EMAIL',
] as const;
export type FieldErrorCode = (typeof FIELD_ERROR_CODES)[number];

export interface ApiErrorBody {
  code: ErrorCode;
  fields?: Partial<Record<'email' | 'password', FieldErrorCode>>;
  retryAfterSeconds?: number;
}