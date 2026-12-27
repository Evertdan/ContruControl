import { defineConfig } from 'vitest/config';

const alias = { '@': import.meta.dirname };
const integration = { globalSetup: 'tests/integration/postgres.ts', testTimeout: 30_000, hookTimeout: 60_000 };
const later = ['tests/integration/tasks.test.ts', 'tests/integration/schema.test.ts'];

export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { name: 'unit', include: ['{core,lib,components,tests/unit}/**/*.test.{ts,tsx}'], testTimeout: 30_000 } },
      {
        resolve: { alias },
        test: { ...integration, name: 'integration', include: ['tests/integration/**/*.test.ts'], exclude: later },
      },
      // One attends the whole queue, and the other keeps a long transaction open, which stops the downloads of every phone.
      { resolve: { alias }, test: { ...integration, name: 'integration-queue', include: later, sequence: { groupOrder: 1 } } },
    ],
  },
});
