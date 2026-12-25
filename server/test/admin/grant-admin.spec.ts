import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(
  new URL('../../scripts/grant-admin.mjs', import.meta.url),
);

describe('admin:grant', () => {
  it.each([
    ['nothing listens', 'postgresql://someone:s3cret@127.0.0.1:1/app'],
    ['the URL is broken', 'postgresql://someone:s3cret@127.0.0.1:none/app'],
  ])('says one short line when %s', (_name, DATABASE_URL) => {
    const run = spawnSync(process.execPath, [SCRIPT, 'a@example.com'], {
      env: { ...process.env, DATABASE_URL },
      encoding: 'utf8',
    });

    expect(run.status).toBe(1);
    expect(run.stdout).toBe('');
    expect(run.stderr.trim()).toBe('Could not connect to the database.');
  });
});
