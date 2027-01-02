import { defineConfig } from 'vitest/config';

const alias = { '@': import.meta.dirname };
// How long a busy machine may take, not a goal of speed: `performance.test.ts` has that one.
const integration = { globalSetup: 'tests/integration/postgres.ts', testTimeout: 90_000, hookTimeout: 90_000 };
const later = ['tests/integration/tasks.test.ts', 'tests/integration/schema.test.ts'];
const alone = ['tests/integration/performance.test.ts'];

export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { name: 'unit', include: ['{core,lib,components,tests/unit}/**/*.test.{ts,tsx}'], testTimeout: 30_000 } },
      {
        resolve: { alias },
        test: { ...integration, name: 'integration', setupFiles: 'tests/integration/apart.ts', include: ['tests/integration/**/*.test.ts'], exclude: [...later, ...alone] },
      },
      // One attends the whole queue, and the other keeps a long transaction open, which stops the downloads of every phone.
      { resolve: { alias }, test: { ...integration, name: 'integration-queue', include: later, sequence: { groupOrder: 1 } } },
      // It measures time, so nothing else can be using the machine.
      { resolve: { alias }, test: { ...integration, name: 'integration-alone', include: alone, sequence: { groupOrder: 2 } } },
    ],
  },
});
