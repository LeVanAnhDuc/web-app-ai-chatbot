export default {
  '*.{ts,tsx}': () => 'pnpm -r --if-present type-check',
};
