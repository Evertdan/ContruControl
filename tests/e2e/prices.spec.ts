import { expect, type Page, test } from '@playwright/test';
import { legible as violations } from './legible';

const cement = { id: 'p1', supplier_id: 's1', supplier: 'Materiales del Centro', material_id: 'm1', name: 'Cemento gris', unit: 'bulto', category: null, current_price_cents: 185_00, version: 1, archived_at: null, priced_on: '2026-01-20', change_cents: 10_00 as number | null };
const gravel = { ...cement, id: 'p2', material_id: null, name: 'Grava 3/4', unit: 'm³', current_price_cents: 450_00, change_cents: 0 };
const supplier = { id: 's1', version: 1, name: 'Materiales del Centro', contact_name: 'Juan Martínez', phone: '7715550133', email: null, address: null, city: null, notes: null, archived_at: null as string | null, categories: [], credit_days: 15, price_request: 'Hola' };

async function open(page: Page, more: object = {}, role = 'admin') {
  const server = { products: [cement, gravel], sent: [] as { path: string; body: Record<string, unknown> }[], refuse: '', isLower: false };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/api/suppliers/s1', (route) => route.fulfill({ json: { ...supplier, ...more } }));
  await page.route('**/api/materials?*', (route) => route.fulfill({ json: { data: [{ id: 'm3', name: 'Varilla 3/8', unit: 'pza' }], next_cursor: null } }));
  await page.route(/\/api\/products/, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === 'GET') return route.fulfill({ json: { data: server.products, next_cursor: null } });
    const body = route.request().postDataJSON();
    server.sent.push({ path, body });
    if (server.isLower) return route.fulfill({ status: 403, json: { error: { code: 'FORBIDDEN', message: 'Solo un gerente o un Admin puede bajar un precio.', fields: { price_cents: 'Solo un gerente o un Admin puede bajar un precio.' } } } });
    if (server.refuse && path.includes(server.refuse)) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa el precio.', fields: { price_cents: 'Escribe un precio mayor que cero.' } } } });
    server.products = path === '/api/products' ? [...server.products, { ...cement, ...body, current_price_cents: body.price_cents, change_cents: null }] : server.products.map((one) => (path.includes(one.id) ? { ...one, change_cents: body.price_cents - one.current_price_cents, current_price_cents: body.price_cents } : one));
    return route.fulfill({ json: {} });
  });
  await page.goto('/proveedores/s1');
  return server;
}

const shown = (page: Page, text: string) => page.getByText(text).filter({ visible: true });

test('several prices are updated at once, and one that fails does not repeat the others', async ({ page, isMobile }) => {
  const server = await open(page);
  await expect(shown(page, 'Subió $10.00')).toBeVisible();
  await expect(shown(page, 'Sin cambio')).toBeVisible();
  if (!isMobile) {
    await expect(page.getByRole('link', { name: /Comparar precios/ })).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'Comparar precios de Cemento gris' })).toHaveAttribute('href', '/proveedores/comparar?material=m1');
  }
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
  await expect(shown(page, 'Bajó $5.00')).toBeVisible();
});

test('a resident knows who lowers a price, and which one was refused', async ({ page }) => {
  const server = await open(page, {}, 'resident');
  await page.getByRole('button', { name: 'Actualizar precios' }).click();
  await expect(page.getByText('Para bajar un precio, pídelo a un gerente o a un Admin.')).toBeVisible();
  server.isLower = true;
  await page.getByLabel('Grava 3/4, m³').fill('440');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByLabel('Grava 3/4, m³')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel('Cemento gris, bulto')).not.toHaveAttribute('aria-invalid', 'true');
  expect(await violations(page)).toEqual([]);
});

test('a product tied to a material takes its unit', async ({ page }) => {
  const server = await open(page, {}, 'resident');
  await page.getByRole('button', { name: 'Agregar producto' }).click();
  await page.getByLabel('Producto', { exact: true }).fill('Varilla corrugada');
  await page.getByLabel('Material (opcional)').selectOption('m3');
  await expect(page.getByLabel('Unidad')).toHaveValue('pza');
  await page.getByLabel('Precio', { exact: true }).fill('95');
  await expect(page.getByLabel('Es combustible')).not.toBeChecked();
  await page.getByLabel('Es combustible').check();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Guardar producto' }).click();
  await expect(page.getByText('Guardamos el producto.')).toBeVisible();
  expect(server.sent[0]!.body).toMatchObject({ supplier_id: 's1', material_id: 'm3', unit: 'pza', price_cents: 95_00, is_fuel: true });
  await expect(shown(page, 'Primer precio')).toBeVisible();
});

test('a product says that it is fuel, and editing it changes the mark', async ({ page }) => {
  const server = await open(page);
  const product = { ...cement, is_fuel: true, prices: [] };
  await page.route('**/api/products/p1', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: product });
    const body = route.request().postDataJSON();
    server.sent.push({ path: '', body });
    return route.fulfill({ json: Object.assign(product, body) });
  });
  await page.goto('/proveedores/producto/p1');
  const says = page.getByText('Es combustible: si se paga en efectivo, su IVA no se recupera.');
  await expect(says).toBeVisible();
  await page.getByRole('button', { name: 'Editar producto' }).click();
  await expect(page.getByLabel('Es combustible')).toBeChecked();
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('Es combustible').uncheck();
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(says).toBeHidden();
  expect(server.sent[0]!.body).toMatchObject({ is_fuel: false, name: 'Cemento gris' });
});

test('nothing is added to an archived supplier', async ({ page }) => {
  await open(page, { archived_at: '2026-01-20T00:00:00Z' });
  await expect(shown(page, '$185.00')).toBeVisible();
  for (const name of ['Agregar producto', 'Actualizar precios']) await expect(page.getByRole('button', { name })).toHaveCount(0);
});

test('prices are one card: a table with its action on a desktop, a row per product on a phone', async ({ page, isMobile }) => {
  await open(page);
  const card = page.getByRole('region', { name: 'Precios', exact: true });
  if (isMobile) {
    await expect(card.getByRole('link', { name: /Cemento gris, bulto.*Subió \$10\.00 el 20 ene.*\$185\.00/ })).toHaveAttribute('href', '/proveedores/producto/p1');
    await expect(card.getByRole('table')).toHaveCount(0);
  } else {
    await expect(card.getByRole('table', { name: 'Precios del proveedor' })).toBeVisible();
    const heading = (await card.getByRole('heading', { name: 'Precios' }).boundingBox())!;
    const button = (await card.getByRole('button', { name: 'Actualizar precios' }).boundingBox())!;
    expect(button.y).toBeLessThan(heading.y + heading.height);
  }
  await card.getByRole('button', { name: 'Actualizar precios' }).click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByRole('status')).toHaveText('No cambia pedidos ya creados.');
  await expect(panel.getByRole('button', { name: 'Cancelar' })).toHaveCount(isMobile ? 0 : 1);
  if (isMobile) return;
  const [cancel, save] = await Promise.all(['Cancelar', 'Guardar'].map(async (name) => (await panel.getByRole('button', { name, exact: true }).boundingBox())!));
  expect(cancel!.y).toBe(save!.y);
  await panel.getByRole('button', { name: 'Cancelar' }).click();
  await expect(panel).toHaveCount(0);
});

test('the history of a price has its title once, and the table keeps its name', async ({ page }) => {
  await open(page);
  await page.route('**/api/products/p1', (route) => route.fulfill({ json: { ...cement, prices: [{ id: 'h1', price_cents: 185_00, change_cents: 10_00, recorded_at: '2026-01-20T18:00:00Z', author: 'Ana' }] } }));
  await page.goto('/proveedores/producto/p1');
  await expect(page.getByRole('table', { name: 'Historial de precios' })).toBeVisible();
  await expect(page.getByText('Subió $10.00')).toBeVisible();
  expect(await page.getByText('Historial de precios').evaluateAll((all) => all.filter((one) => one.getBoundingClientRect().width > 1).length)).toBe(1);
  expect(await violations(page)).toEqual([]);
});
