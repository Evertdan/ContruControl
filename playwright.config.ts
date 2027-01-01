import { defineConfig, devices } from '@playwright/test';

// scripts/test-e2e.sh picks a free port, so several worktrees can test at the same time.
const port = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: 'tests/e2e',
  // scripts/test-e2e.sh runs it by itself after the others.
  testIgnore: process.env.E2E_WITHOUT_SLOW_PHONE ? '**/slow-phone.spec.ts' : [],
  forbidOnly: Boolean(process.env.CI),
  // Several verifications share a machine: a page can take more than the usual 5 seconds to open.
  timeout: 90_000,
  expect: { timeout: 20_000 },
  // The welcome was already seen; welcome.spec.ts starts without it.
  // Requests that a service worker makes cannot be simulated. airplane.spec.ts allows it.
  use: { baseURL, serviceWorkers: 'block', storageState: { cookies: [], origins: [{ origin: baseURL, localStorage: [{ name: 'cc_welcome', value: '1' }] }] } },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'] } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: `npm run start -- -H 127.0.0.1 -p ${port}`,
    url: baseURL,
    env: { DATABASE_URL: 'postgresql://cc_app@127.0.0.1:1/none', APP_URL: baseURL, BETTER_AUTH_SECRET: 'only-for-the-browser-tests-0123456789' },
  },
});
