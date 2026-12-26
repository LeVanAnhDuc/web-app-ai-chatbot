import {
  ERROR_CODES,
  FIELD_ERROR_CODES,
  type ErrorCode,
  type FieldErrorCode,
} from '@ai-chatbot/shared';
import { chatErrorStatus } from '@/libs/chatTransport';

/** Everything the chat can show an error panel for; each has `errors.<code>` in vi.json. */
export type ChatErrorCode = ErrorCode | FieldErrorCode | 'NETWORK';

function asErrorCode(value: unknown): ErrorCode | null {
  return typeof value === 'string' && (ERROR_CODES as readonly string[]).includes(value)
    ? (value as ErrorCode)
    : null;
}

function fieldCode(fields: unknown, key: string): FieldErrorCode | null {
  const value =
    typeof fields === 'object' && fields !== null ? (fields as Record<string, unknown>)[key] : null;
  return typeof value === 'string' && (FIELD_ERROR_CODES as readonly string[]).includes(value)
    ? (value as FieldErrorCode)
    : null;
}

/**
 * Classifies what `useChat` reports. An error inside the stream carries only the code as
 * its message (`PROVIDER_RATE_LIMITED`, ...). A failed POST is an HTTP error whose message
 * is the JSON body `{ code, fields? }`. Anything else (fetch rejected) is a network failure.
 */
export function chatErrorCode(error: unknown): ChatErrorCode {
  const message = error instanceof Error ? error.message : '';
  const direct = asErrorCode(message);
  if (direct) return direct;

  if (chatErrorStatus(error) === null) return 'NETWORK';

  try {
    const body = JSON.parse(message) as { code?: unknown; fields?: unknown };
    const code = asErrorCode(body.code);
    if (code === 'VALIDATION_FAILED') {
      return (
        fieldCode(body.fields, 'skillId') ??
        fieldCode(body.fields, 'modelId') ??
        fieldCode(body.fields, 'modelIds') ??
        fieldCode(body.fields, 'message') ??
        fieldCode(body.fields, 'attachments') ??
        code
      );
    }
    if (code) return code;
  } catch {
    // Not JSON (proxy error page, empty body): fall through.
  }
  return 'INTERNAL';
}

/** The server turned the request down before it stored or deleted anything. */
export function isRefusal(error: unknown): boolean {
  const code = chatErrorCode(error);
  return chatErrorStatus(error) === 400 || code === 'CHAT_BUSY' || code === 'QUOTA_EXCEEDED';
}

/** The code the server stores with a failed answer; null for a lost connection, a stop to it. */
export const storedErrorCode = (code: ChatErrorCode | null): ErrorCode | null => asErrorCode(code);

/**
 * The models a QUOTA_EXCEEDED refusal names as used up today, or the `asked` ones when it
 * names none; empty for any other error.
 */
export function usedUpModelIds(error: unknown, asked: string[]): string[] {
  if (chatErrorCode(error) !== 'QUOTA_EXCEEDED') return [];
  try {
    const { modelIds } = JSON.parse((error as Error).message) as { modelIds?: unknown };
    const named = Array.isArray(modelIds) ? modelIds.filter((id) => typeof id === 'string') : [];
    return named.length > 0 ? named : asked;
  } catch {
    return asked; // only the code came, without a body
  }
}
