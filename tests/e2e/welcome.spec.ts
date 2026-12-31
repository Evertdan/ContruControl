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

for (const role of ['resident', 'accountant']) {
  test(`who does not quote is not told to, as ${role}`, async ({ page }) => {
    await openHelp(page, role);
    for (const title of ['Crear una cotización', 'Trabajar sin conexión']) await page.locator('summary').filter({ hasText: title }).click();
    await expect(page.getByText('Las cotizaciones las crea el Admin o el Gerente.')).toBeVisible();
    await expect(page.getByText('Toca «Cotizar»', { exact: false })).toHaveCount(0);
    await expect(page.getByText(/Borradores de cotización/)).toHaveCount(0);
    await expect(page.getByText('Borradores de pedido.')).toHaveCount(role === 'resident' ? 1 : 0);
  });
}

test('the help is filtered by what is needed, without accents or capital letters', async ({ page }) => {
  await openHelp(page, 'admin');
  const field = page.getByRole('searchbox', { name: '¿Qué necesitas?' });
  const topics = page.locator('summary');
  await field.fill('COTIZACION');
  await expect(topics.filter({ hasText: 'Crear una cotización' })).toBeVisible();
  await expect(topics.filter({ hasText: 'Autorizar gastos' })).toHaveCount(0);
  await field.fill('prenomina');
  await expect(topics).toHaveText([/Trabajar sin conexión/]);
  await field.fill('contador');
  await expect(topics).toHaveText([/Invitar a tu equipo/]);
  await field.fill('zzz');
  await expect(topics).toHaveCount(0);
  await expect(page.getByText('No encontramos ese tema')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await field.fill('');
  await expect(topics).toHaveCount(4);
});

test('the help has the drawing of the team over one card of topics', async ({ page }) => {
  await openHelp(page, 'admin');
  const card = page.locator('.cc-card.cc-help');
  await expect(card.getByRole('heading', { name: 'Empieza aquí' })).toBeVisible();
  await expect(card.locator('summary')).toHaveCount(4);
  await expect(page.getByRole('searchbox', { name: '¿Qué necesitas?' })).toHaveAttribute('placeholder', '¿Qué necesitas?');
  // It comes from the built files: they are kept to open without a signal.
  const url = await page.locator('.cc-help-drawing').evaluate((one) => getComputedStyle(one).backgroundImage.slice(5, -2));
  expect(url).toContain('/_next/static/');
  expect(await page.evaluate((from) => fetch(from).then((answer) => answer.text()), url)).toContain('<svg');
});
