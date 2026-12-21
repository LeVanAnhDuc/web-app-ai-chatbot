import type { ErrorCode, FieldErrorCode } from '@ai-chatbot/shared';

/** i18n key for an API error code or a per-field validation code (NFR-I18N-01). */
export function errorKey(code: ErrorCode | FieldErrorCode): `errors.${string}` {
  return `errors.${code}`;
}
