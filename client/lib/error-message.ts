import type { ErrorCode, FieldErrorCode } from '@ai-chatbot/shared';
import { ApiError } from './api';

/** i18n key for an API error code or a per-field validation code (NFR-I18N-01). */
export function errorKey(code: ErrorCode | FieldErrorCode): `errors.${string}` {
  return `errors.${code}`;
}

/** Seconds to wait when the API answered 429 with a hint, else null. */
export function retryAfterSeconds(err: unknown): number | null {
  if (err instanceof ApiError && err.status === 429) {
    return err.body?.retryAfterSeconds ?? null;
  }
  return null;
}

/** i18n key for anything a request can throw: network failure, API error, or the unexpected. */
export function apiErrorKey(err: unknown): `errors.${string}` {
  if (err instanceof ApiError) {
    if (err.body) return errorKey(err.body.code);
    if (err.status === 0) return 'errors.NETWORK';
  }
  return 'errors.INTERNAL';
}
