import { execFileSync } from 'node:child_process';
import 'dotenv/config';
import pg from 'pg';
import { assertSafeTestDatabase } from './utils/test-database.js';

/** Creates the test database if absent, then applies migrations to it. */
export default async function globalSetup(): Promise<void> {
  const url = process.env.DATABASE_URL_TEST;
  if (!url) return; // e2e suite skips itself, see health.e2e-spec.ts
  assertSafeTestDatabase(url, process.env.DATABASE_URL);

  const target = new URL(url);
  const dbName = decodeURIComponent(target.pathname.slice(1));
  if (!/^[A-Za-z0-9_]+$/.test(dbName)) {
    throw new Error('DATABASE_URL_TEST has an unsupported database name');
  }

  const admin = new URL(url);
  admin.pathname = '/postgres';
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const found = await client.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [dbName],
    );
    if (found.rowCount === 0) await client.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await client.end();
  }

  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, DATABASE_URL: url },
  });
}
