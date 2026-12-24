// Makes an existing account an admin: the only way to get the first one.
// Usage: pnpm --filter @ai-chatbot/server admin:grant <email>
import { fileURLToPath } from 'node:url';
import { normalizeEmail } from '@ai-chatbot/shared';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config({
  path: fileURLToPath(new URL('../.env', import.meta.url)),
  quiet: true,
});

const email = normalizeEmail(process.argv[2] ?? '');
if (!email) {
  console.error('Usage: admin:grant <email>');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set (server/.env)');
  process.exit(1);
}

let client;
try {
  client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
} catch {
  // Never the error itself: it can hold the connection string.
  console.error('Could not connect to the database.');
  process.exit(1);
}
try {
  const changed = await client.query(
    `UPDATE "User" SET role = 'admin', "updatedAt" = $2 WHERE email = $1 AND role <> 'admin'`,
    [email, new Date()],
  );
  if (changed.rowCount) {
    console.log('Granted: the account is now an admin.');
  } else {
    const found = await client.query('SELECT 1 FROM "User" WHERE email = $1', [
      email,
    ]);
    if (found.rowCount) {
      console.log('Nothing changed: the account is already an admin.');
    } else {
      console.error('No account with that email.');
      process.exitCode = 1;
    }
  }
} finally {
  await client.end();
}
