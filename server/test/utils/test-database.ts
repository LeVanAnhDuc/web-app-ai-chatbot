/** host:port/database of a Postgres URL, lower-cased; null when it does not parse. */
export function databaseIdentity(url: string): string | null {
  try {
    const u = new URL(url);
    const port = u.port || '5432';
    const db = decodeURIComponent(u.pathname.replace(/^\//, ''));
    return `${u.hostname.toLowerCase()}:${port}/${db}`;
  } catch {
    return null;
  }
}

/**
 * Refuses a test database that is the dev database: the e2e helpers TRUNCATE
 * tables, so pointing DATABASE_URL_TEST at DATABASE_URL would wipe dev data.
 */
export function assertSafeTestDatabase(
  testUrl: string | undefined,
  devUrl: string | undefined,
): void {
  if (!testUrl) {
    throw new Error('DATABASE_URL_TEST is required for the DB-backed tests');
  }
  const test = databaseIdentity(testUrl);
  if (!test) throw new Error('DATABASE_URL_TEST is not a valid URL');
  if (devUrl && databaseIdentity(devUrl) === test) {
    throw new Error(
      'DATABASE_URL_TEST points at the same database as DATABASE_URL; ' +
        'refusing to run tests that truncate tables. Use a separate database.',
    );
  }
}
