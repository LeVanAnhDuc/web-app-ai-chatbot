import { describe, expect, it } from 'vitest';
import { assertSafeTestDatabase, databaseIdentity } from './test-database.js';

const DEV = 'postgresql://u:p@localhost:5432/aichatbot';

describe('databaseIdentity', () => {
  it('ignores credentials, query string and default port', () => {
    expect(databaseIdentity('postgresql://a:b@LocalHost/db?schema=x')).toBe(
      'localhost:5432/db',
    );
  });

  it('returns null for garbage', () => {
    expect(databaseIdentity('not a url')).toBeNull();
  });
});

describe('assertSafeTestDatabase', () => {
  it('accepts a different database on the same server', () => {
    expect(() =>
      assertSafeTestDatabase(
        'postgresql://u:p@localhost:5432/aichatbot_test',
        DEV,
      ),
    ).not.toThrow();
  });

  it('accepts the same database name on another port', () => {
    expect(() =>
      assertSafeTestDatabase('postgresql://u:p@localhost:5433/aichatbot', DEV),
    ).not.toThrow();
  });

  it('throws when host, port and database match the dev URL', () => {
    expect(() =>
      assertSafeTestDatabase(
        'postgresql://other:pw@localhost/aichatbot?x=1',
        DEV,
      ),
    ).toThrow(/same database/);
  });

  it('throws when unset or invalid', () => {
    expect(() => assertSafeTestDatabase(undefined, DEV)).toThrow(/required/);
    expect(() => assertSafeTestDatabase('nope', DEV)).toThrow(/valid URL/);
  });
});
