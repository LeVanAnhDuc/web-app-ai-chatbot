import { describe, expect, it } from 'vitest';
import { APICallError } from 'ai';
import {
  PROVIDER_TIMEOUT_REASON,
  mapProviderError,
} from './provider-errors.js';

const SECRET_TEXT = 'leaky-provider-message sk-123';

function apiError(statusCode: number, responseBody?: string): APICallError {
  return new APICallError({
    message: SECRET_TEXT,
    url: 'https://example.test',
    requestBodyValues: {},
    statusCode,
    responseBody,
  });
}

function abortWith(reason: unknown): Error {
  const controller = new AbortController();
  controller.abort(reason);
  const err = new Error('aborted');
  err.name = 'AbortError';
  (err as Error & { cause?: unknown }).cause = controller.signal.reason;
  return err;
}

describe('mapProviderError', () => {
  it('maps HTTP 429 to PROVIDER_RATE_LIMITED', () => {
    expect(mapProviderError(apiError(429))).toBe('PROVIDER_RATE_LIMITED');
  });

  it('maps a quota / RESOURCE_EXHAUSTED marker to PROVIDER_RATE_LIMITED', () => {
    expect(
      mapProviderError(
        apiError(400, '{"error":{"status":"RESOURCE_EXHAUSTED"}}'),
      ),
    ).toBe('PROVIDER_RATE_LIMITED');
    expect(mapProviderError(new Error('You exceeded your current quota'))).toBe(
      'PROVIDER_RATE_LIMITED',
    );
  });

  it('finds 429 evidence only present in a RetryError-shaped lastError', () => {
    const retry = Object.assign(new Error('Failed after 3 attempts'), {
      name: 'AI_RetryError',
      reason: 'maxRetriesExceeded',
      lastError: apiError(429),
      errors: [apiError(429)],
    });
    expect(mapProviderError(retry)).toBe('PROVIDER_RATE_LIMITED');
  });

  it('does not trust a "quota" message when the error has a 5xx status', () => {
    const err = new APICallError({
      message: 'quota service temporarily down',
      url: 'https://example.test',
      requestBodyValues: {},
      statusCode: 500,
    });
    expect(mapProviderError(err)).toBe('PROVIDER_UNAVAILABLE');
  });

  it('maps a 503 to PROVIDER_UNAVAILABLE', () => {
    expect(mapProviderError(apiError(503))).toBe('PROVIDER_UNAVAILABLE');
  });

  it('maps a network failure to PROVIDER_UNAVAILABLE', () => {
    expect(mapProviderError(new TypeError('fetch failed'))).toBe(
      'PROVIDER_UNAVAILABLE',
    );
  });

  it('maps an unknown value to PROVIDER_UNAVAILABLE', () => {
    expect(mapProviderError('boom')).toBe('PROVIDER_UNAVAILABLE');
    expect(mapProviderError(undefined)).toBe('PROVIDER_UNAVAILABLE');
  });

  it('maps an abort carrying our timeout reason to PROVIDER_TIMEOUT', () => {
    expect(mapProviderError(abortWith(PROVIDER_TIMEOUT_REASON))).toBe(
      'PROVIDER_TIMEOUT',
    );
  });

  it('maps an abort with a foreign reason (client stop) to UNAVAILABLE', () => {
    expect(mapProviderError(abortWith(new Error('user stop')))).toBe(
      'PROVIDER_UNAVAILABLE',
    );
  });

  it('recognises a timeout via signal.reason on the error itself', () => {
    const err = Object.assign(new Error('x'), {
      name: 'AbortError',
      reason: PROVIDER_TIMEOUT_REASON,
    });
    expect(mapProviderError(err)).toBe('PROVIDER_TIMEOUT');
  });

  it('returns only a code, never the original message', () => {
    for (const input of [
      apiError(429),
      apiError(500),
      new Error(SECRET_TEXT),
    ]) {
      const out = mapProviderError(input);
      expect(out).toMatch(/^PROVIDER_[A-Z_]+$/);
      expect(out).not.toContain('leaky');
    }
  });
});
