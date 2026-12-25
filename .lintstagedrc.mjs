/** The command line of cmd.exe is short: past this many files, check the whole client. */
const MAX_FILES = 30;

const quote = (files) => files.map((file) => JSON.stringify(file)).join(' ');
const inClient = (files) => files.filter((file) => /[\\/]client[\\/]/.test(file));
const client = 'pnpm --filter @ai-chatbot/client exec';

export default {
  // One list, so the steps run in order: the fixes must be in place before the type-check.
  // The type-check builds `shared` only if its dist is missing or stale (never `--clean` under a
  // running watcher), then checks every package. See scripts/type-check-staged.mjs.
  '*.{ts,tsx}': (files) => {
    const mine = inClient(files);
    const target = mine.length > MAX_FILES ? 'src' : quote(mine);
    return [
      ...(mine.length > 0
        ? [`${client} eslint --fix ${target}`, `${client} prettier --write ${target}`]
        : []),
      'node scripts/type-check-staged.mjs',
    ];
  },
};
