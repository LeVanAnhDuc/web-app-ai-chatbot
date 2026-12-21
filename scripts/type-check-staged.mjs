// Commit-hook type-check. Builds `shared` only when its output is missing, so a
// commit never runs `tsup --clean` underneath a running `shared dev` watcher.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

function run(args) {
  const res = spawnSync('pnpm', args, { stdio: 'inherit', shell: true });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

if (!existsSync('shared/dist/index.d.ts')) run(['build:shared']);
run(['-r', '--if-present', 'type-check']);
