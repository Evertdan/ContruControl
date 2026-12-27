import { expect, test } from '@playwright/test';

const answer = (state: string) => ({ json: { state, checked_at: '2026-01-27T16:35:00.000Z' } });

test('without its database the app says so and reveals no detail', async ({ page, request }) => {
  const response = await request.get('/api/system/status');
  expect(response.status()).toBe(503);
  expect(Object.keys(await response.json()).sort()).toEqual(['checked_at', 'state']);
  expect(response.headers()['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  await page.goto('/estado');
  await expect(page.getByText('Sin servicio')).toBeVisible();
});

test('shows loading, working and slow', async ({ page }) => {
  let state = 'ok';
  await page.route('**/api/system/status', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.fulfill(answer(state));
  });
  await page.goto('/estado');
  await expect(page.getByText('Revisando el servicio')).toBeVisible();
  await expect(page.getByText('Funcionando')).toBeVisible();
  await expect(page.getByText(/Revisado: 27 ene 2026/)).toBeVisible();
  state = 'slow';
  await page.getByRole('button', { name: 'Revisar de nuevo' }).click();
  await expect(page.getByText('Lento')).toBeVisible();
});

test('explains an error and a lost connection, and recovers', async ({ page, context }) => {
  await page.route('**/api/system/status', (route) => route.fulfill({ status: 500, body: 'x' }));
  await page.goto('/estado');
  await expect(page.getByRole('alert').getByText('No pudimos revisar el servicio')).toBeVisible();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Revisar de nuevo' }).click();
  await expect(page.getByText('Sin conexión')).toBeVisible();
  await context.setOffline(false);
  await page.unroute('**/api/system/status');
  await page.route('**/api/system/status', (route) => route.fulfill(answer('ok')));
  await page.getByRole('button', { name: 'Revisar de nuevo' }).click();
  await expect(page.getByText('Funcionando')).toBeVisible();
});
