import { describe, expect, it } from 'vitest';
import { chatErrorCode, usedUpModelIds } from './chatErrors';

function http(status: number, body: string) {
  return Object.assign(new Error(body), { statusCode: status });
}

describe('chatErrorCode', () => {
  it('reads the code from an in-stream error', () => {
    expect(chatErrorCode(new Error('PROVIDER_RATE_LIMITED'))).toBe('PROVIDER_RATE_LIMITED');
    expect(chatErrorCode(new Error('PROVIDER_TIMEOUT'))).toBe('PROVIDER_TIMEOUT');
  });

  it('reads the code from a failed POST body', () => {
    expect(chatErrorCode(http(409, '{"code":"CHAT_BUSY"}'))).toBe('CHAT_BUSY');
    expect(chatErrorCode(http(500, '{"code":"INTERNAL"}'))).toBe('INTERNAL');
  });

  it('maps field errors of a 400 to their own code', () => {
    const body = '{"code":"VALIDATION_FAILED","fields":{"modelId":"MODEL_UNAVAILABLE"}}';
    expect(chatErrorCode(http(400, body))).toBe('MODEL_UNAVAILABLE');
    expect(
      chatErrorCode(
        http(400, '{"code":"VALIDATION_FAILED","fields":{"message":"MESSAGE_TOO_LONG"}}'),
      ),
    ).toBe('MESSAGE_TOO_LONG');
  });

  it('treats an unreadable HTTP failure as INTERNAL and a rejected fetch as NETWORK', () => {
    expect(chatErrorCode(http(502, '<html>bad gateway</html>'))).toBe('INTERNAL');
    expect(chatErrorCode(new TypeError('Failed to fetch'))).toBe('NETWORK');
  });
});

describe('usedUpModelIds', () => {
  it('reads the models a QUOTA_EXCEEDED names', () => {
    const body = '{"code":"QUOTA_EXCEEDED","modelIds":["a","b"]}';
    expect(usedUpModelIds(http(429, body), ['c'])).toEqual(['a', 'b']);
  });

  it.each([
    http(429, '{"code":"QUOTA_EXCEEDED"}'),
    http(429, '{"code":"QUOTA_EXCEEDED","modelIds":[]}'),
    new Error('QUOTA_EXCEEDED'),
  ])('falls back to the models that were asked when it names none', (error) => {
    expect(usedUpModelIds(error, ['c'])).toEqual(['c']);
  });

  it('is empty for any other error', () => {
    expect(usedUpModelIds(http(502, '<html>'), ['c'])).toEqual([]);
    expect(usedUpModelIds(undefined, ['c'])).toEqual([]);
  });
});
