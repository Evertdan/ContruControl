import { expect, type Page, test } from '@playwright/test';
import { exportSays } from './exported';
import { legible as violations } from './legible';

const one = (id: string, name: string, price_cents: number, cost_cents: number, margin_bp: number) => ({ id, name, price_cents, cost_cents, margin_bp, target_margin: '0.25', version: 2, quote_id: null, description: null });
const [slab, wall, grill] = [one('s1', 'Losa de concreto', 12_500_00, 9_375_00, 2500), one('s2', 'Muro de tabique', 8_200_00, 6_396_00, 2200), one('s3', 'Parrilla de block', 5_000_00, 4_240_00, 1520)];

async function open(page: Page, path: string, data = [slab, wall, grill]) {
  const server = { sent: [] as { path: string; body: Record<string, unknown> }[], problem: undefined as object | undefined };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'admin', project_ids: [], limits: {} } } }));
  await page.route('**/api/quotes/**', (route) => route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'No encontramos esta cotización.' } } }));
  await page.route('**/api/exports', (route) => {
    server.sent.push({ path: '/api/exports', body: route.request().postDataJSON() });
    return route.fulfill({ body: 'a', contentType: 'text/csv' });
  });
  await page.route(/\/api\/simulations/, (route) => {
    const [request, { pathname }] = [route.request(), new URL(route.request().url())];
    if (request.method() === 'POST') {
      server.sent.push({ path: pathname, body: request.postDataJSON() });
      return server.problem ? route.fulfill({ status: 422, json: { error: server.problem } }) : route.fulfill({ status: 201, json: {} });
    }
    return route.fulfill({ json: pathname === '/api/simulations' ? { data, next_cursor: null } : { ...slab, items: [], result: { reaches_target: true } } });
  });
  await page.goto(path);
  return server;
}

test('two or more are compared, and exported as they are chosen', async ({ page }) => {
  const server = await open(page, '/simulador/comparar');
  await expect(page.getByRole('button', { name: 'Comparar', exact: true })).toBeDisabled();
  await page.getByLabel(/Losa de concreto/).check();
  await page.getByLabel(/Muro de tabique/).check();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Comparar', exact: true }).click();
  await expect(page.getByText('Losa de concreto deja 3 puntos más de margen que la siguiente.')).toBeVisible();
  await expect(page.getByText('$3,125.00')).toBeVisible();
  await expect(page.getByText('Parrilla de block')).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Exportar' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel(/CSV/).check();
  await sheet.getByRole('button', { name: 'Exportar' }).click();
  await expect(sheet.getByRole('link', { name: 'Descargar' })).toBeVisible();
  expect(server.sent[0]!.body).toEqual({ type: 'simulations', format: 'csv', filters: { ids: 's1,s2' } });
});

test('the one with more margin is quoted from the comparison', async ({ page }) => {
  const server = await open(page, '/simulador/comparar');
  await page.getByLabel(/Losa de concreto/).check();
  await page.getByLabel(/Muro de tabique/).check();
  await page.getByRole('button', { name: 'Comparar', exact: true }).click();
  await page.getByRole('button', { name: 'Cotizar Losa de concreto' }).click();
  await expect(page).toHaveURL(/\/cotizaciones\/[0-9a-f-]{36}\/editar$/);
  expect(server.sent).toEqual([{ path: '/api/simulations/s1/convert', body: { id: expect.any(String), version: 2 } }]);
});

test('with only one there is nothing to compare', async ({ page }) => {
  await open(page, '/simulador/comparar', [slab]);
  await expect(page.getByText('Hacen falta dos simulaciones')).toBeVisible();
});

test('it becomes a draft quote, and a price under its cost is refused', async ({ page, isMobile }) => {
  const server = await open(page, '/simulador/s1');
  server.problem = { code: 'PRICE_BELOW_COST', message: 'El precio es menor que el costo. Súbelo antes de cotizar.' };
  const toQuote = page.getByRole('button', { name: isMobile ? 'Cotizar' : 'Convertir en cotización', exact: true });
  await toQuote.click();
  await expect(page.getByText('El precio es menor que el costo. Súbelo antes de cotizar.')).toBeVisible();
  server.problem = undefined;
  await toQuote.click();
  await expect(page).toHaveURL(/\/cotizaciones\/[0-9a-f-]{36}\/editar$/);
  expect(server.sent[1]).toEqual({ path: '/api/simulations/s1/convert', body: { id: server.sent[0]!.body.id, version: 2 } });
});

test('a price that is not saved does not become a quote', async ({ page, isMobile }) => {
  const server = await open(page, '/simulador/s1');
  await page.getByLabel('Precio de venta').fill('99000');
  await page.getByRole('button', { name: isMobile ? 'Cotizar' : 'Convertir en cotización', exact: true }).click();
  await expect(page.getByText('Guarda los cambios antes de cotizar.')).toBeInViewport();
  expect(server.sent).toEqual([]);
});

test('each one is a card with its margin on a phone, and a row with a bar on a desktop', async ({ page, isMobile }) => {
  await open(page, '/simulador/comparar');
  await page.getByLabel(/Losa de concreto/).check();
  await page.getByLabel(/Muro de tabique/).check();
  await page.getByRole('button', { name: 'Comparar', exact: true }).click();
  await expect(page.getByRole('table')).toHaveCount(isMobile ? 0 : 1);
  await expect(page.getByRole('region', { name: 'Losa de concreto' })).toHaveCount(isMobile ? 1 : 0);
  await expect(page.getByRole('progressbar', { name: 'Margen de Losa de concreto' })).toHaveAttribute('value', '25');
  const actions = page.locator(isMobile ? '.cc-footer' : '.cc-shell__title');
  await expect(actions.getByRole('button', { name: 'Exportar' })).toBeVisible();
  await expect(actions.getByRole('button', { name: 'Cotizar Losa de concreto' })).toBeVisible();
  await page.getByRole('button', { name: 'Elegir otras' }).click();
  await expect(page.getByLabel(/Losa de concreto/)).toBeChecked();
});

test('the export says how many simulations go out', async ({ page }) => {
  await open(page, '/simulador/comparar');
  await page.getByLabel(/Losa de concreto/).check();
  await page.getByLabel(/Muro de tabique/).check();
  await page.getByRole('button', { name: 'Comparar', exact: true }).click();
  await exportSays(page, '2 simulaciones con costo, precio y margen.');
});
