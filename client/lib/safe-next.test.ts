import { describe, expect, it } from 'vitest';
import { safeNext } from './safe-next';

describe('safeNext', () => {
  it('keeps a plain same-origin path', () => {
    expect(safeNext('/c/123')).toBe('/c/123');
  });

  it('keeps a path with a query string', () => {
    expect(safeNext('/c/123?x=1')).toBe('/c/123?x=1');
  });

  it.each([null, undefined, ''])('falls back to / for %s', (raw) => {
    expect(safeNext(raw)).toBe('/');
  });

  it.each([
    '//evil.com',
    'https://evil.com',
    '/\\evil.com',
    '/login',
    '/register?next=/',
    '/login/x',
    'evil.com',
    'javascript:alert(1)',
    '/\tfoo',
  ])('rejects %j and falls back to /', (raw) => {
    expect(safeNext(raw)).toBe('/');
  });
});
