import { defineConfig } from 'vitest/config';

const alias = { '@': import.meta.dirname };
const integration = { globalSetup: 'tests/integration/postgres.ts', testTimeout: 30_000, hookTimeout: 60_000 };
const queue = 'tests/integration/tasks.test.ts';

export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { name: 'unit', include: ['{core,lib,components,tests/unit}/**/*.test.{ts,tsx}'], testTimeout: 30_000 } },
      {
        resolve: { alias },
        test: { ...integration, name: 'integration', include: ['tests/integration/**/*.test.ts'], exclude: [queue] },
      },
      // It empties and attends the whole queue, so it runs alone, after the others.
      { resolve: { alias }, test: { ...integration, name: 'integration-queue', include: [queue], sequence: { groupOrder: 1 } } },
    ],
  },
});
