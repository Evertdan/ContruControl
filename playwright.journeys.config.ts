import { defineConfig, devices } from '@playwright/test';

/** Journeys through the real server and its own PostgreSQL. scripts/test-journeys.sh gives the port. */
export default defineConfig({
  testDir: 'tests/journeys',
  globalSetup: './tests/journeys/setup.ts',
  forbidOnly: Boolean(process.env.CI),
  // One at a time: two browsers at once take longer on a busy machine.
  workers: 1,
  // A whole journey, on a machine that several verifications share.
  timeout: 240_000,
  expect: { timeout: 30_000 },
  // The day of the browser is the one of the company: nobody collects tomorrow.
  use: { baseURL: `http://127.0.0.1:${process.env.JOURNEYS_PORT}`, timezoneId: 'America/Mexico_City', locale: 'es-MX', actionTimeout: 30_000 },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'] } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
});
