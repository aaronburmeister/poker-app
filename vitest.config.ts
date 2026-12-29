import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'url';
import { join, dirname } from 'path';

const root = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@poker/shared': join(root, 'shared/src/index.ts'),
    },
  },
  test: {
    // Some tests simulate thousands of hands, which takes longer on GitHub's machines
    testTimeout: 30_000,
    include: [
      'server/src/__tests__/**/*.test.ts',
      'shared/src/__tests__/**/*.test.ts',
      'client/src/**/__tests__/**/*.test.ts',
    ],
  },
});
