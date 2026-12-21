// Commit-hook type-check. Builds `shared` only when its output is missing or
// older than its sources, so a commit never runs `tsup --clean` underneath a
// running `shared dev` watcher (the watcher keeps dist fresh).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

function run(args) {
  const res = spawnSync('pnpm', args, { stdio: 'inherit', shell: true });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

function newestMtime(dir) {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    // Test files are not part of dist, so editing them never makes it stale.
    if (!entry.isDirectory() && /\.test\.[cm]?[jt]sx?$/.test(entry.name)) {
      continue;
    }
    const mtime = entry.isDirectory()
      ? newestMtime(path)
      : statSync(path).mtimeMs;
    if (mtime > newest) newest = mtime;
  }
  return newest;
}

const DIST = 'shared/dist/index.d.ts';
if (
  !existsSync(DIST) ||
  newestMtime('shared/src') > statSync(DIST).mtimeMs
) {
  run(['build:shared']);
}
run(['-r', '--if-present', 'type-check']);
