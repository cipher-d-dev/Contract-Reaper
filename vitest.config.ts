import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Test against source, so `npm test` works without a build first.
    alias: {
      '@contractreaper/contracts': fileURLToPath(new URL('./packages/contracts/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
    // CLI and MCP tests spawn the engine in a child process.
    testTimeout: 60_000,
  },
});
