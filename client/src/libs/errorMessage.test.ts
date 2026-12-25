import { describe, expect, it } from 'vitest';
import { ERROR_CODES, FIELD_ERROR_CODES } from '@ai-chatbot/shared';
import vi from '@/locales/vi';
import { ApiError } from './api';
import { apiErrorKey, errorKey } from './errorMessage';

function lookup(key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], vi);
}

describe('errorKey', () => {
  it.each([...ERROR_CODES, ...FIELD_ERROR_CODES])(
    '%s maps to a key that exists in vi.json',
    (code) => {
      const key = errorKey(code);
      expect(key.startsWith('errors.')).toBe(true);
      expect(typeof lookup(key)).toBe('string');
      expect((lookup(key) as string).length).toBeGreaterThan(0);
    },
  );
});

describe('errorBodies', () => {
  it.each(['PROVIDER_RATE_LIMITED', 'PROVIDER_TIMEOUT', 'PROVIDER_UNAVAILABLE', 'CHAT_BUSY'])(
    '%s has a body sentence in vi.json',
    (code) => {
      expect(typeof lookup(`errorBodies.${code}`)).toBe('string');
    },
  );
});

describe('apiErrorKey', () => {
  it('maps a network ApiError (status 0, null body) to errors.NETWORK', () => {
    expect(apiErrorKey(new ApiError(0, null))).toBe('errors.NETWORK');
  });

  it('maps an ApiError with a body to errorKey(body.code)', () => {
    expect(apiErrorKey(new ApiError(409, { code: 'AUTH_EMAIL_TAKEN' }))).toBe(
      'errors.AUTH_EMAIL_TAKEN',
    );
  });

  it('maps a non-JSON ApiError and any other value to errors.INTERNAL', () => {
    expect(apiErrorKey(new ApiError(502, null))).toBe('errors.INTERNAL');
    expect(apiErrorKey(new Error('boom'))).toBe('errors.INTERNAL');
    expect(apiErrorKey('x')).toBe('errors.INTERNAL');
  });
});
