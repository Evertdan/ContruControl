import { defineConfig } from 'vitest/config';

const alias = { '@': import.meta.dirname };

export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { name: 'unit', include: ['{core,lib,components,tests/unit}/**/*.test.{ts,tsx}'], testTimeout: 30_000 } },
      {
        resolve: { alias },
        test: { name: 'integration', include: ['tests/integration/**/*.test.ts'], globalSetup: 'tests/integration/postgres.ts', testTimeout: 30_000, hookTimeout: 60_000 },
      },
    ],
  },
});
