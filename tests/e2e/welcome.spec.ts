import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

test.describe('on a new device', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('the welcome tells what the app is for, only the first time', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Tu obra, en el bolsillo' })).toBeVisible();
    expect(await violations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await expect(page.getByRole('heading', { name: 'Cotiza en 2 minutos' })).toBeVisible();
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await expect(page.getByRole('heading', { name: 'Funciona sin señal' })).toBeVisible();
    await expect(page.getByText('Paso 3 de 3')).toBeAttached();
    await page.getByRole('link', { name: 'Crear cuenta' }).click();
    await expect(page).toHaveURL(/\/crear-cuenta$/);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'ContruControl' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Tu obra, en el bolsillo' })).toHaveCount(0);
  });

  test('it can be skipped, and it does not come back', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Saltar' }).click();
    await expect(page.getByRole('link', { name: 'Entrar' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('link', { name: 'Entrar' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Saltar' })).toHaveCount(0);
  });
});

async function openHelp(page: Page, role: string) {
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: { auto_approve_limit_cents: 2_000_00, manager_approve_limit_cents: 20_000_00 } } } }));
  await page.goto('/ayuda');
}

test('the help explains quotes, working without a signal, roles and limits', async ({ page }) => {
  await openHelp(page, 'admin');
  for (const title of ['Crear una cotización', 'Trabajar sin conexión', 'Invitar a tu equipo', 'Autorizar gastos']) await page.locator('summary').filter({ hasText: title }).click();
  await expect(page.getByText('Se guarda en tu teléfono y se sube solo', { exact: false })).toBeVisible();
  await expect(page.getByText('suma hasta $2,000.00', { exact: false })).toBeVisible();
  await expect(page.getByText('hasta $20,000.00', { exact: false })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Cambiar los límites' })).toHaveAttribute('href', '/ajustes/limites');
  expect(await violations(page)).toEqual([]);
});

test('a resident is not sent where they cannot enter', async ({ page }) => {
  await openHelp(page, 'resident');
  for (const title of ['Crear una cotización', 'Invitar a tu equipo', 'Autorizar gastos']) await page.locator('summary').filter({ hasText: title }).click();
  await expect(page.getByText('Tú eres Residente.')).toBeVisible();
  for (const name of ['Cotizar ahora', 'Ir a mi equipo', 'Cambiar los límites']) await expect(page.getByRole('link', { name })).toHaveCount(0);
});
