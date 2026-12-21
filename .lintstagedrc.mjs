export default {
  // Root script: builds `shared` once, then type-checks every package.
  // Running each package's own type-check would rebuild `shared` (tsup --clean) concurrently.
  '*.{ts,tsx}': () => 'pnpm type-check',
};
