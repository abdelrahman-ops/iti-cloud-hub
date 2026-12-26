import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@cloudhub/shared': resolve(__dirname, 'packages/shared/src/index.ts'),
      '@cloudhub/validation': resolve(__dirname, 'packages/validation/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
