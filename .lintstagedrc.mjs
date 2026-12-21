export default {
  // Builds `shared` only if its dist is missing (never `--clean` under a running watcher),
  // then type-checks every package. See scripts/type-check-staged.mjs.
  '*.{ts,tsx}': () => 'node scripts/type-check-staged.mjs',
};
