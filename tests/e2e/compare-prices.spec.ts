import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const offer = (product_id: string, supplier: string, price_cents: number, over_cheapest_cents: number) => ({ product_id, supplier_id: `de-${supplier}`, supplier, price_cents, over_cheapest_cents, priced_on: '2026-01-12', change_cents: null });
const cement = { id: 'm1', name: 'Cemento gris', unit: 'bulto', offers: [offer('p1', 'Ferretería López', 179_00, 0), offer('p2', 'Materiales del Centro', 185_00, 6_00)] };
const gravel = { id: 'm2', name: 'Grava 3/4', unit: 'm³', offers: [offer('p3', 'Materiales del Centro', 450_00, 0)] };
const prices = [{ id: 'h2', price_cents: 185_00, change_cents: 10_00, recorded_at: '2026-01-20T17:00:00Z', author: 'Ana López' }, { id: 'h1', price_cents: 175_00, change_cents: null, recorded_at: '2026-01-05T17:00:00Z', author: null }];
const product = { id: 'p2', supplier_id: 's1', supplier: 'Materiales del Centro', material_id: 'm1', name: 'Cemento gris 50 kg', unit: 'bulto', category: null, current_price_cents: 185_00, version: 2, archived_at: null as string | null, prices };
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, path: string, { role = 'admin', materials = [cement, gravel] } = {}) {
  const server = { product, sent: [] as { method: string; path: string; body: object | null }[] };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/api/materials?*', (route) => route.fulfill({ json: { data: materials, next_cursor: null } }));
  await page.route('**/api/materials/*/prices', (route) => route.fulfill({ json: [cement, gravel].find(({ id }) => route.request().url().includes(id)) }));
  await page.route(/\/api\/products\//, (route) => {
    const [method, at] = [route.request().method(), new URL(route.request().url()).pathname];
    if (method !== 'GET') {
      server.sent.push({ method, path: at, body: route.request().postDataJSON() });
      server.product = { ...server.product, ...(method === 'PATCH' ? route.request().postDataJSON() : { archived_at: at.endsWith('/archive') ? '2026-01-21T00:00:00Z' : null }) };
    }
    return route.fulfill({ json: server.product });
  });
  await page.goto(path);
  return server;
}

test('the cheapest comes first, with what is saved in what will be bought', async ({ page, isMobile }) => {
  await open(page, '/proveedores/comparar');
  await expect(page.getByLabel('Material', { exact: true })).toHaveValue('m1');
  await expect(page.getByRole('list', { name: /Quién lo vende/ }).getByRole('listitem').first()).toContainText('Ferretería López');
  await expect(page.getByText('Más barato', { exact: true })).toHaveCount(1);
  await page.getByLabel('¿Cuánto vas a comprar?').fill('50');
  await expect(page.getByText('$6.00 por bulto: $300.00 en 50. No incluye flete.')).toBeVisible();
  await page.getByLabel('¿Cuánto vas a comprar?').fill('2,5');
  await expect(page.getByText('$15.00 en 2.5.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  if (isMobile) return;
  await expect(page.getByText('No vende')).toBeVisible();
  await page.getByRole('button', { name: 'Grava 3/4, m³' }).click();
  await expect(page.getByLabel('Material', { exact: true })).toHaveValue('m2');
  await expect(page.getByText('Más barato', { exact: true })).toHaveCount(0);
});

test('without prices tied to a material it says what to do', async ({ page }) => {
  await open(page, '/proveedores/comparar', { materials: [] });
  await expect(page.getByText('Aún no hay qué comparar')).toBeVisible();
});

test('a product says who changed its price and when, and is edited or archived', async ({ page }) => {
  const server = await open(page, '/proveedores/producto/p2');
  await expect(page.getByText('Subió $10.00')).toBeVisible();
  await expect(page.getByText('Ana López')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Comparar con otros proveedores' })).toHaveAttribute('href', '/proveedores/comparar?material=m1');
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Editar producto' }).click();
  await page.getByLabel('Producto', { exact: true }).fill('Cemento gris');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cemento gris' })).toBeVisible();
  await page.getByRole('button', { name: 'Archivar' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archivar' }).click();
  await expect(page.getByText('ya no se puede pedir')).toBeVisible();
  expect(server.sent).toMatchObject([{ method: 'PATCH', path: '/api/products/p2', body: { version: 2, material_id: 'm1', unit: 'bulto' } }, { method: 'POST', path: '/api/products/p2/archive' }]);
});

test('a resident sees the history but does not edit', async ({ page }) => {
  await open(page, '/proveedores/producto/p2', { role: 'resident' });
  await expect(page.getByText('Ana López')).toBeVisible();
  for (const name of ['Editar producto', 'Archivar']) await expect(page.getByRole('button', { name })).toHaveCount(0);
});
