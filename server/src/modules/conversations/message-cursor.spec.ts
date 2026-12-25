import { describe, expect, it } from 'vitest';
import { decodeMessageCursor, encodeMessageCursor } from './message-cursor.js';

const CONV = '11111111-1111-4111-8111-111111111111';
const raw = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

describe('message cursor', () => {
  it('round-trips a seq beyond the safe integer range, url-safe', () => {
    const c = { conversationId: CONV, seq: 9007199254740993n };
    const s = encodeMessageCursor(c);
    expect(s).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeMessageCursor(s)).toEqual(c);
  });

  it.each([
    '',
    '%%%',
    'abc',
    raw(null),
    raw({ c: CONV }),
    raw({ c: 'nope', s: '1' }),
    raw({ c: CONV, s: 1 }),
    raw({ c: CONV, s: '-1' }),
    raw({ c: CONV, s: '1 OR 1=1' }),
    // Past bigint: Postgres would answer with a 500.
    raw({ c: CONV, s: '9223372036854775808' }),
  ])('garbage %j gives null', (s) => {
    expect(decodeMessageCursor(s)).toBeNull();
  });
});
