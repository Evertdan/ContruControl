import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const cement = { id: 'p1', supplier_id: 's1', supplier: 'Materiales del Centro', material_id: 'm1', name: 'Cemento gris', unit: 'bulto', category: null, current_price_cents: 185_00, version: 1, archived_at: null, priced_on: '2026-01-20', change_cents: 10_00 as number | null };
const gravel = { ...cement, id: 'p2', material_id: null, name: 'Grava 3/4', unit: 'm³', current_price_cents: 450_00, change_cents: 0 };
const supplier = { id: 's1', version: 1, name: 'Materiales del Centro', contact_name: 'Juan Martínez', phone: '7715550133', email: null, address: null, city: null, notes: null, archived_at: null as string | null, categories: [], credit_days: 15, price_request: 'Hola' };
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, more: object = {}, role = 'admin') {
  const server = { products: [cement, gravel], sent: [] as { path: string; body: Record<string, unknown> }[], refuse: '' };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/api/suppliers/s1', (route) => route.fulfill({ json: { ...supplier, ...more } }));
  await page.route('**/api/materials?*', (route) => route.fulfill({ json: { data: [{ id: 'm3', name: 'Varilla 3/8', unit: 'pza' }], next_cursor: null } }));
  await page.route(/\/api\/products/, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === 'GET') return route.fulfill({ json: { data: server.products, next_cursor: null } });
    const body = route.request().postDataJSON();
    server.sent.push({ path, body });
    if (server.refuse && path.includes(server.refuse)) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa el precio.', fields: { price_cents: 'Escribe un precio mayor que cero.' } } } });
    server.products = path === '/api/products' ? [...server.products, { ...cement, ...body, current_price_cents: body.price_cents, change_cents: null }] : server.products.map((one) => (path.includes(one.id) ? { ...one, change_cents: body.price_cents - one.current_price_cents, current_price_cents: body.price_cents } : one));
    return route.fulfill({ json: {} });
  });
  await page.goto('/proveedores/s1');
  return server;
}

test('several prices are updated at once, and one that fails does not repeat the others', async ({ page }) => {
  const server = await open(page);
  await expect(page.getByText('Subió $10.00')).toBeVisible();
  await expect(page.getByText('Sin cambio')).toBeVisible();
  await expect(page.getByRole('link', { name: /Comparar precios/ })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Comparar precios de Cemento gris' })).toHaveAttribute('href', '/proveedores/comparar?material=m1');
  await page.getByRole('button', { name: 'Actualizar precios' }).click();
  await page.getByLabel('Cemento gris, bulto').fill('180');
  await page.getByLabel('Grava 3/4, m³').fill('0');
  server.refuse = 'p2';
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Los anteriores ya se guardaron.')).toBeVisible();
  await expect(page.getByText('Escribe un precio mayor que cero.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  server.refuse = '';
  await page.getByLabel('Grava 3/4, m³').fill('460.50');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Actualizamos 2 precios.')).toBeVisible();
  expect(server.sent.map(({ path, body }) => [path, body.price_cents])).toEqual([['/api/products/p1/prices', 180_00], ['/api/products/p2/prices', 0], ['/api/products/p2/prices', 460_50]]);
  await expect(page.getByText('Bajó $5.00')).toBeVisible();
});

test('a product tied to a material takes its unit', async ({ page }) => {
  const server = await open(page, {}, 'resident');
  await page.getByRole('button', { name: 'Agregar producto' }).click();
  await page.getByLabel('Producto', { exact: true }).fill('Varilla corrugada');
  await page.getByLabel('Material (opcional)').selectOption('m3');
  await expect(page.getByLabel('Unidad')).toHaveValue('pza');
  await page.getByLabel('Precio', { exact: true }).fill('95');
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Guardar producto' }).click();
  await expect(page.getByText('Guardamos el producto.')).toBeVisible();
  expect(server.sent[0]!.body).toMatchObject({ supplier_id: 's1', material_id: 'm3', unit: 'pza', price_cents: 95_00 });
  await expect(page.getByText('Primer precio')).toBeVisible();
});

test('nothing is added to an archived supplier', async ({ page }) => {
  await open(page, { archived_at: '2026-01-20T00:00:00Z' });
  await expect(page.getByText('$185.00')).toBeVisible();
  for (const name of ['Agregar producto', 'Actualizar precios']) await expect(page.getByRole('button', { name })).toHaveCount(0);
});
