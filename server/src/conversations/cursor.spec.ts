import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor } from './cursor.js';

const ID = '11111111-1111-4111-8111-111111111111';

describe('cursor', () => {
  it('round-trips', () => {
    const c = { lastMessageAt: new Date('2026-12-21T10:20:30.123Z'), id: ID };
    const s = encodeCursor(c);
    expect(s).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(s)).toEqual(c);
  });

  it.each([
    '%%%',
    '',
    'abc',
    Buffer.from('null').toString('base64url'),
    Buffer.from('{"lastMessageAt":"x","id":"y"}').toString('base64url'),
    Buffer.from(
      `{"lastMessageAt":"2026-12-21T10:20:30.123Z","id":"nope"}`,
    ).toString('base64url'),
    Buffer.from(
      `{"lastMessageAt":"2026-13-45T10:20:30.123Z","id":"${ID}"}`,
    ).toString('base64url'),
  ])('garbage %j gives null', (s) => {
    expect(decodeCursor(s)).toBeNull();
  });
});
