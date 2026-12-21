import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts', '**/*.int-spec.ts'],
    globalSetup: ['./test/global-setup.ts'],
    setupFiles: ['dotenv/config'],
    fileParallelism: false,
    // Register/login hash with argon2, which is slow by design.
    testTimeout: 30_000,
  },
});
