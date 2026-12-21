import type { ErrorCode } from '@ai-chatbot/shared';

export type ProviderErrorCode = Extract<
  ErrorCode,
  'PROVIDER_RATE_LIMITED' | 'PROVIDER_TIMEOUT' | 'PROVIDER_UNAVAILABLE'
>;

/**
 * Pass this as the reason of the AbortController that enforces our provider
 * timeout (`controller.abort(PROVIDER_TIMEOUT_REASON)`). fetch rejects with the
 * reason itself, so identity is how a timeout is told apart from a client stop.
 */
export const PROVIDER_TIMEOUT_REASON: Error = Object.assign(
  new Error('provider timeout'),
  { name: 'TimeoutError' },
);

const RATE_LIMIT_MARKER = /resource[_ ]exhausted|quota|rate[ -]?limit/i;
const MAX_DEPTH = 5;

/** The error plus whatever it wraps (cause, AI SDK RetryError.lastError, abort reason). */
function chain(err: unknown): unknown[] {
  const out: unknown[] = [];
  let current: unknown = err;
  for (let i = 0; i < MAX_DEPTH && current !== undefined; i++) {
    out.push(current);
    if (typeof current !== 'object' || current === null) break;
    const node = current as Record<string, unknown>;
    if (node.reason !== undefined) out.push(node.reason);
    current = node.cause ?? node.lastError;
  }
  return out;
}

function isRateLimited(node: unknown): boolean {
  if (typeof node !== 'object' || node === null) return false;
  const e = node as Record<string, unknown>;
  if (e.statusCode === 429 || e.status === 429) return true;
  // A message is free text: trust it only when there is no HTTP status to
  // go by (a 5xx that merely mentions "quota" stays UNAVAILABLE). The
  // structured fields still count (e.g. 400 + RESOURCE_EXHAUSTED body).
  const fields = [e.responseBody, e.statusText, e.code, e.status];
  if (typeof e.statusCode !== 'number') fields.push(e.message);
  return fields.some(
    (v) => typeof v === 'string' && RATE_LIMIT_MARKER.test(v),
  );
}

/**
 * Maps whatever the provider call threw to a public error code. The raw
 * provider message is deliberately dropped (invariant #11): it can carry
 * request details and is not for the client or the logs.
 */
export function mapProviderError(err: unknown): ProviderErrorCode {
  const nodes = chain(err);
  if (nodes.includes(PROVIDER_TIMEOUT_REASON)) return 'PROVIDER_TIMEOUT';
  if (nodes.some(isRateLimited)) return 'PROVIDER_RATE_LIMITED';
  return 'PROVIDER_UNAVAILABLE';
}
