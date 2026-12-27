import { spawnSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

test('the home page opens in Spanish', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'ContruControl' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es-MX');
});

test('the app stops and names the missing variable', () => {
  const env = { ...process.env, DATABASE_URL: '', APP_URL: 'http://127.0.0.1' };
  const result = spawnSync('npx', ['next', 'start', '-H', '127.0.0.1', '-p', '0'], { env, encoding: 'utf8', timeout: 20_000 });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('DATABASE_URL');
});

test('the health route answers without cache', async ({ request }) => {
  const response = await request.get('/api/health');
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: 'ok' });
  expect(response.headers()['cache-control']).toContain('no-store');
});
