export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'AUTH_EMAIL_TAKEN',
  'AUTH_INVALID_CREDENTIALS',
  'AUTH_REFRESH_INVALID',
  'UNAUTHENTICATED',
  'RATE_LIMITED',
  'FORBIDDEN_ORIGIN',
  'NOT_FOUND',
  'PROVIDER_RATE_LIMITED',
  'PROVIDER_TIMEOUT',
  'PROVIDER_UNAVAILABLE',
  'CHAT_DUPLICATE',
  'CHAT_BUSY',
  'LIMIT_REACHED',
  'CONVERSATION_CHANGED',
  'COMPARE_PENDING',
  'QUOTA_EXCEEDED',
  'OWN_ROLE',
  'PLUGIN_UNREACHABLE',
  'PLUGIN_TOO_MANY_TOOLS',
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
  'MODEL_UNAVAILABLE',
  'MESSAGE_EMPTY',
  'MESSAGE_TOO_LONG',
  'TITLE_EMPTY',
  'TITLE_TOO_LONG',
  'TEXT_TOO_LONG',
  'NAME_INVALID',
  'NAME_TAKEN',
  'SKILL_NOT_FOUND',
  'DOCUMENTS_TOO_LONG',
  'LIMIT_INVALID',
] as const;
export type FieldErrorCode = (typeof FIELD_ERROR_CODES)[number];

export interface ApiErrorBody {
  code: ErrorCode;
  fields?: Partial<Record<string, FieldErrorCode>>;
  retryAfterSeconds?: number;
  /** QUOTA_EXCEEDED: the models that are used up. */
  modelIds?: string[];
}