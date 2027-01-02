import { expect, test, type Page } from '@playwright/test';
import { legible } from './legible';

const open = (page: Page, role = 'admin') => page.goto(`/componentes/navegacion?rol=${role}`);
const main = (page: Page) => page.getByRole('navigation', { name: 'Principal' });
const accessible = async (page: Page) => expect(await legible(page)).toEqual([]);

test('a phone has its bar at the thumb and a desktop on the left', async ({ page }, { project }) => {
  await open(page);
  await expect(main(page)).toHaveCount(1); // the hidden one is not announced
  const box = (await main(page).boundingBox())!;
  const { width, height } = page.viewportSize()!;
  if (project.name === 'desktop') {
    expect([box.x, box.width]).toEqual([0, 240]);
    await expect(main(page).getByRole('link')).toHaveText(['Inicio', 'Clientes', 'Cotizaciones', 'Obras', 'Finanzas', 'Personal', 'Bitácoras', 'Estimaciones', 'Proveedores', 'Pedidos', 'Inventario', 'Equipos', 'Simulador', 'Reportes', 'Ajustes']);
  } else {
    expect(Math.round(box.y + box.height)).toBe(height);
    await expect(main(page).getByRole('link')).toHaveText(['Inicio', 'Cotizar', 'Finanzas', 'Más']);
    for (const target of await main(page).locator('a, button').all()) {
      const size = (await target.boundingBox())!;
      expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(48);
    }
    const account = (await page.getByRole('button', { name: /^Mi cuenta/ }).boundingBox())!; // the bell is just before it
    const bell = (await page.getByRole('link', { name: /^Avisos/ }).boundingBox())!;
    expect([Math.round(account.x + account.width), Math.round(account.x - bell.x - bell.width)]).toEqual([width - 12, 8]);
    await page.setViewportSize({ width: 320, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.setViewportSize({ width, height });
  }
  await accessible(page);
});

test('the central button offers only what a resident can capture', async ({ page }, { project }) => {
  test.skip(project.name === 'desktop', 'the central button belongs to the phone bar');
  await open(page, 'residente');
  await expect(main(page).getByRole('link')).toHaveText(['Inicio', 'Lista', 'Bitácora', 'Más']);
  await page.getByRole('button', { name: 'Registrar' }).click();
  const sheet = page.getByRole('dialog', { name: 'Registrar' });
  await expect(sheet.getByRole('link').locator('strong')).toHaveText(['Gasto', 'Pase de lista', 'Bitácora', 'Pedido']);
  await accessible(page);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: 'Registrar' })).toBeFocused();
});

test('the account menu leads to every place of the account', async ({ page }) => {
  await open(page, 'contador');
  await page.getByRole('button', { name: 'Mi cuenta: Roberto López, Contador' }).click();
  const sheet = page.getByRole('dialog', { name: 'Mi cuenta' });
  await expect(sheet.getByRole('link').locator('strong')).toHaveText(['Mi perfil', 'Cambiar de empresa', 'Seguridad', 'Ayuda']);
  await expect(sheet.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible();
  await expect(sheet).toContainText('Constructora López · Contador');
  await accessible(page);
  await sheet.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(sheet).toBeHidden();
});

const member = (role: string) => ({ profile: { name: 'Persona de Prueba' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [] } });
test('a private screen waits for the account, and says when it cannot load it', async ({ page, isMobile }) => {
  let answers = 0;
  await page.route('**/api/me', (route) => (answers++ ? route.fulfill({ json: member('manager') }) : route.abort()));
  await page.goto('/inicio');
  await expect(page.locator('.cc-alert[role=alert]')).toHaveText(/No pudimos cargar tu cuenta/);
  await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible();
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByRole('heading', { name: isMobile ? 'Hola, Persona de Prueba' : /^Resumen de / })).toBeVisible();
  await expect(main(page).getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page');
  await accessible(page);
});

test('who lost the access to the company goes to choose another', async ({ page }) => {
  await page.route('**/api/me', (route) => route.fulfill({ status: 403, json: { error: { code: 'MEMBERSHIP_REVOKED' } } }));
  await page.route('**/api/organizations', (route) => route.fulfill({ json: { user_id: 'ana', name: 'Persona de Prueba', items: [] } }));
  await page.goto('/inicio');
  await expect(page).toHaveURL('/empresas');
});

for (const [path, role, title, back, place] of [
  ['/finanzas/cobro', 'accountant', 'Por cobrar', '/finanzas', 'Finanzas'], ['/finanzas/pagar', 'accountant', 'Por pagar', '/finanzas', 'Finanzas'], ['/finanzas/movimientos', 'accountant', 'Movimientos', '/finanzas', 'Finanzas'], ['/finanzas', 'resident', 'Mis gastos', '/inicio', 'Más'],
] as const) {
  test(`on a phone, «${title}» keeps the bar and its way back`, async ({ page, isMobile }) => {
    test.skip(!isMobile, 'a desktop always has its bar');
    await page.route('**/api/me', (route) => route.fulfill({ json: member(role) }));
    await page.goto(path);
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Regresar' })).toHaveAttribute('href', back);
    await expect(main(page).getByRole('link', { name: place })).toHaveAttribute('aria-current', 'page');
    await accessible(page);
  });
}

test('on a phone, a screen with its own action still has no bar', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a desktop always has its bar');
  await page.route('**/api/me', (route) => route.fulfill({ json: member('accountant') }));
  await page.goto('/finanzas/gasto');
  await expect(page.getByRole('link', { name: 'Regresar' })).toBeVisible();
  await expect(main(page)).toHaveCount(0);
});
