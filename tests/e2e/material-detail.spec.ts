import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const material = '50000000-0000-4000-8000-000000000001';
const [garcia, central] = ['c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002'];
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, role = 'manager') {
  const server = { sent: [] as { method: string; path: string; body: Record<string, unknown> }[], count: '12', problem: undefined as object | undefined };
  const places = [{ id: central, name: 'Bodega central', kind: 'warehouse', project_id: null }, { id: garcia, name: 'Casa García', kind: 'project', project_id: 'p1' }, { id: 'c3', name: 'Obra ajena', kind: 'project', project_id: 'p2' }];
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route('**/api/inventory/locations?*', (route) => route.fulfill({ json: { data: places, next_cursor: null } }));
  await page.route('**/api/inventory/stock?*', (route) => route.fulfill({ json: { data: [{ id: material, name: 'Cemento gris 50 kg', unit: 'bultos', category: null, quantity: String(40 + Number(server.count)), value_cents: 9_620_00, places: [
    { location_id: central, name: 'Bodega central', kind: 'warehouse', quantity: '40', minimum_quantity: null, status: 'enough' }, { location_id: garcia, name: 'Casa García', kind: 'project', quantity: server.count, minimum_quantity: '30', status: 'low' },
  ] }], next_cursor: null, places: [] } }));
  await page.route(/\/api\/(inventory\/movements|materials)/, (route) => {
    const request = route.request();
    if (request.url().endsWith('/prices')) return route.fulfill({ json: { offers: [{ product_id: 'x1', supplier_id: 's1', supplier: 'Materiales López', price_cents: 180_00, over_cheapest_cents: 0 }, { product_id: 'x2', supplier_id: 's2', supplier: 'Ferretería Sur', price_cents: 185_00, over_cheapest_cents: 5_00 }] } });
    if (request.url().endsWith(material) && request.method() === 'GET' && !request.url().includes('movements')) return route.fulfill({ json: { id: material, last_cost_cents: 185_00 } });
    if (request.method() === 'GET') return route.fulfill({ json: { data: [{ id: 'v1', type: 'consumption', material_id: material, material: 'Cemento gris 50 kg', unit: 'bultos', quantity: '38', occurred_on: '2026-01-26', reason: 'Losa', author: 'Luis Hernández', from_location_id: garcia, from_name: 'Casa García', to_location_id: null, to_name: null, order_id: null, order_folio: null }], next_cursor: null } });
    server.sent.push({ method: request.method(), path: new URL(request.url()).pathname, body: request.postDataJSON() });
    if (server.problem) return route.fulfill({ status: 422, json: { error: server.problem } });
    server.count = '11';
    return route.fulfill({ json: {} });
  });
  await page.goto(`/inventario/${material}`);
  return server;
}

test('a material says where it is and what moved', async ({ page }) => {
  await open(page);
  await expect(page.getByText('Casa García tiene 12 bultos; el mínimo es 30.')).toBeVisible();
  await expect(page.getByText('−38 bultos')).toBeVisible();
  await expect(page.getByText('Uso en Casa García')).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('a count keeps its reason, and shows what the server refuses', async ({ page }) => {
  const server = await open(page);
  await page.getByRole('button', { name: 'Ajustar existencia' }).click();
  const sheet = page.getByRole('dialog', { name: 'Ajustar existencia' });
  await expect(sheet.getByRole('option', { name: 'Obra ajena' })).toHaveCount(0);
  await sheet.getByLabel('Ubicación').selectOption('Casa García');
  await expect(sheet.getByText('El sistema dice 12 bultos.')).toBeVisible();
  server.problem = { code: 'VALIDATION_FAILED', message: 'Revisa el movimiento.', fields: { counted_quantity: 'Es lo mismo que dice el sistema.' } };
  await sheet.getByLabel('Contados').fill('12');
  await sheet.getByLabel('Dañado').check();
  await sheet.getByRole('button', { name: 'Ajustar', exact: true }).click();
  await expect(sheet.getByText('Es lo mismo que dice el sistema.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  server.problem = undefined;
  await sheet.getByLabel('Contados').fill('10,5');
  await expect(sheet.getByText('La diferencia de 1.5 bultos, $277.50, queda registrada.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Ajustar', exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText('Casa García tiene 11 bultos; el mínimo es 30.')).toBeVisible();
  const [first, second] = server.sent;
  expect(second!.body).toEqual({ type: 'adjustment', id: first!.body.id, material_id: material, location_id: garcia, counted_quantity: '10.5', reason: 'Dañado' });
});

test('the minimum of a place is changed or removed', async ({ page }) => {
  const server = await open(page);
  await page.getByRole('button', { name: 'Cambiar mínimo' }).click();
  const sheet = page.getByRole('dialog', { name: 'Mínimo de Cemento gris 50 kg' });
  await sheet.getByLabel('Ubicación').selectOption('Casa García');
  await expect(sheet.getByLabel('Avisar cuando queden')).toHaveValue('30');
  await sheet.getByLabel('Avisar cuando queden').fill('');
  await sheet.getByRole('button', { name: 'Guardar' }).click();
  await expect(sheet).toHaveCount(0);
  expect(server.sent).toEqual([{ method: 'PUT', path: `/api/materials/${material}/minimums`, body: { location_id: garcia, minimum_quantity: null } }]);
  await page.getByRole('button', { name: 'Cambiar mínimo' }).click();
  await sheet.getByLabel('Avisar cuando queden').fill('2,5');
  await sheet.getByRole('button', { name: 'Guardar' }).click();
  await expect.poll(() => server.sent[1]?.body).toMatchObject({ minimum_quantity: '2.5' });
});

test('a resident sees it but does not adjust it', async ({ page }) => {
  await open(page, 'resident');
  await expect(page.getByText('−38 bultos')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ajustar existencia' })).toHaveCount(0);
});

test('what is running out is ordered from who sells it', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Pedir' }).click();
  const sheet = page.getByRole('dialog', { name: 'Pedir Cemento gris 50 kg' });
  await expect(sheet.getByRole('link', { name: /Ferretería Sur.*\$5\.00 más caro/ })).toBeVisible();
  await expect(sheet.getByRole('link', { name: /Materiales López.*El más barato/ })).toHaveAttribute('href', `/pedidos/nuevo?proveedor=s1&producto=x1&lugar=${garcia}`);
  expect(await violations(page)).toEqual([]);
});

test('a phone shows what is on site, the places and the main actions at the bottom', async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await open(page);
  const hero = page.getByRole('group', { name: 'Hay en la obra' });
  await expect(hero).toContainText('12 bultos');
  await expect(hero).toContainText('Mínimo 30');
  await expect(page.locator('img.cc-drawing')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Dónde hay' }).getByRole('listitem')).toHaveText([/Bodega central.*Bodega.*40 bultos/, /Casa García.*Obra · mínimo 30.*Bajo.*12 bultos/]);
  const main = page.getByRole('region', { name: 'Acción principal' });
  const [move, order] = [await main.getByRole('link', { name: 'Trasladar' }).boundingBox(), await main.getByRole('button', { name: 'Pedir' }).boundingBox()];
  expect(Math.abs(move!.width - order!.width)).toBeLessThan(2);
  const [use, minimum] = [await page.getByRole('link', { name: 'Usar' }).boundingBox(), await page.getByRole('button', { name: 'Cambiar mínimo' }).boundingBox()];
  expect([use!.y, Math.round(use!.width)]).toEqual([minimum!.y, Math.round(minimum!.width)]);
});

test('a desktop puts the places in a table with their total, beside the picture', async ({ page, isMobile }) => {
  test.skip(isMobile);
  await open(page);
  const table = page.getByRole('table', { name: 'Existencias' });
  await expect(table.getByRole('row').last()).toContainText('52 bultos');
  await expect(table.getByText('Sin mínimo')).toBeVisible();
  const title = await page.getByRole('heading', { level: 1 }).boundingBox();
  for (const name of ['Ajustar existencia', 'Pedir']) expect((await page.getByRole('button', { name }).boundingBox())!.y).toBeLessThan(title!.y + title!.height);
  const [left, picture] = [await table.boundingBox(), await page.locator('img.cc-drawing').boundingBox()];
  expect(picture!.x).toBeGreaterThan(left!.x + left!.width);
});
