import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const [garcia, central] = ['c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002'];
const places = [{ id: central, name: 'Bodega central', kind: 'warehouse', project_id: null }, { id: garcia, name: 'Casa García', kind: 'project', project_id: 'p1' }];
const level = (location_id: string, name: string, quantity: string, minimum_quantity: string | null, status: string) => ({ location_id, name, kind: 'project', quantity, minimum_quantity, status });
const stock = [
  { id: 'm1', name: 'Cemento gris 50 kg', unit: 'bultos', category: 'Cementos', quantity: '52', value_cents: 9_620_00, places: [level(central, 'Bodega central', '40', null, 'enough'), level(garcia, 'Casa García', '12', '30', 'low')] },
  { id: 'm2', name: 'Grava 3/4', unit: 'm³', category: null, quantity: '4', value_cents: 1_400_00, places: [level(garcia, 'Casa García', '4', '2', 'enough')] },
];
const move = { material_id: 'm1', material: 'Cemento gris 50 kg', unit: 'bultos', occurred_on: '2026-01-26', reason: null, author: 'Luis Hernández', from_location_id: null, from_name: null, to_location_id: null, to_name: null, order_id: null, order_folio: null };
const movements = [
  { ...move, id: 'v1', type: 'consumption', quantity: '38', from_location_id: garcia, from_name: 'Casa García', reason: 'Losa' },
  { ...move, id: 'v2', type: 'transfer', quantity: '10', from_location_id: central, from_name: 'Bodega central', to_location_id: null, reason: 'Beto' },
  { ...move, id: 'v3', type: 'reception', quantity: '50', to_location_id: garcia, to_name: 'Casa García', order_id: 'o1', order_folio: 'PED-2026-0041' },
];
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, path: string, { isCostHidden = false, isEmpty = false, items = stock, cursor = null as string | null } = {}) {
  const asked: string[] = [];
  const shown = items.map(({ value_cents, ...one }) => ({ ...one, ...(!isCostHidden && { value_cents }) }));
  const totals = [{ location_id: central, name: 'Bodega central', value_cents: 7_400_00 }, { location_id: garcia, name: 'Casa García', value_cents: 3_620_00 }].map(({ value_cents, ...one }) => ({ ...one, ...(!isCostHidden && { value_cents }) }));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role: isCostHidden ? 'resident' : 'manager', project_ids: ['p1'], limits: {} } } }));
  await page.route('**/api/inventory/locations?*', (route) => route.fulfill({ json: { data: places, next_cursor: null } }));
  await page.route('**/api/inventory/stock?*', (route) => { asked.push(new URL(route.request().url()).search); return route.fulfill({ json: { data: isEmpty ? [] : shown, next_cursor: cursor, places: isEmpty ? [] : totals } }); });
  await page.route('**/api/inventory/movements?*', (route) => { asked.push(new URL(route.request().url()).search); return route.fulfill({ json: { data: movements, next_cursor: null } }); });
  await page.goto(path);
  return asked;
}

test('each material says how much there is and which is running out', async ({ page, isMobile }) => {
  const asked = await open(page, '/inventario');
  await expect(page.getByText('Cemento gris 50 kg está en el mínimo o por debajo.')).toBeVisible();
  await expect(page.getByText('$11,020.00')).toBeVisible();
  const link = (name: string) => page.getByRole('link', { name, exact: true }).filter({ visible: true });
  await expect(link('Trasladar')).toHaveCount(1);
  await expect(link(isMobile ? 'Agregar material' : 'Agregar')).toHaveAttribute('href', '/inventario/nuevo');
  await expect(page.getByText('Bajo', { exact: true }).filter({ visible: true })).toHaveCount(1);
  if (!isMobile) await expect(page.getByText('Casa García: 12 bultos, mínimo 30')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('Ubicación').selectOption('Casa García');
  await expect(page.getByText('$3,620.00')).toBeVisible();
  await page.getByRole('button', { name: 'Por acabarse' }).click();
  await expect.poll(() => asked.at(-1)).toBe(`?location_id=${garcia}&low=true`);
});

test('with more pages or a search it claims no total', async ({ page }) => {
  const low = (id: string, name: string) => ({ ...stock[0]!, id, name });
  const bare = { ...stock[1]!, id: 'm3', name: 'Yeso', quantity: '-3', places: [level(garcia, 'Casa García', '-3', null, 'negative')] };
  const unused = { ...stock[1]!, id: 'm4', name: 'Arena', quantity: '0', places: [] };
  await open(page, '/inventario', { items: [low('m1', 'Cemento gris 50 kg'), low('m5', 'Cal'), bare, unused], cursor: 'mas' });
  await expect(page.getByText('Al menos 2 materiales están en el mínimo o por debajo.')).toBeVisible();
  await expect(page.getByText('Sin existencias').filter({ visible: true })).toHaveCount(1);
  await expect(page.getByText('$11,020.00')).toBeVisible();
  await page.getByLabel('Buscar material').fill('ce');
  await expect(page.getByText('Valor al último costo')).toHaveCount(0);
  await page.getByLabel('Buscar material').fill('');
  await expect(page.getByText('$11,020.00')).toBeVisible();
  await page.getByRole('button', { name: 'Por acabarse' }).click();
  await expect(page.getByText('Valor al último costo')).toHaveCount(0);
});

test('who does not see costs does not see what it is worth', async ({ page }) => {
  await open(page, '/inventario', { isCostHidden: true });
  await expect(page.getByRole('link', { name: 'Grava 3/4' }).filter({ visible: true })).toBeVisible();
  await expect(page.getByText('Valor al último costo')).toHaveCount(0);
});

test('without materials it says where they come from', async ({ page }) => {
  await open(page, '/inventario', { isEmpty: true });
  await expect(page.getByText('Aún no hay materiales')).toBeVisible();
});

test('the movements say what, where and who, and are filtered', async ({ page, isMobile }) => {
  const asked = await open(page, '/inventario/movimientos');
  const list = isMobile ? page.getByRole('list', { name: 'Movimientos del 26 ene 2026' }) : page.getByRole('table', { name: 'Lista' });
  if (isMobile) await expect(page.getByRole('heading', { name: '26 ene 2026' })).toBeVisible();
  else for (const name of ['Material', 'Tipo', 'Cantidad', 'Ubicación', 'Fecha']) await expect(list.getByRole('columnheader', { name })).toBeVisible();
  await expect(list.getByText('−38 bultos')).toBeVisible();
  await expect(list.getByText('De Bodega central a otra obra')).toBeVisible();
  await expect(list.getByText('lo llevó Beto · Luis Hernández')).toBeVisible();
  await expect(list.getByRole('link', { name: 'PED-2026-0041' })).toHaveAttribute('href', '/pedidos/o1');
  await page.getByRole('button', { name: 'Filtrar' }).click();
  const sheet = page.getByRole('dialog', { name: 'Filtrar movimientos' });
  await expect(sheet.getByRole('option', { name: 'Grava 3/4' })).toBeAttached();
  await sheet.getByLabel('Salidas').check();
  await sheet.getByLabel('Material').selectOption('Grava 3/4');
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Aplicar' }).click();
  await expect.poll(() => asked.at(-1)).toBe('?view=out&material_id=m2');
  await page.getByRole('button', { name: 'Filtrar (2)' }).click();
  await sheet.getByRole('button', { name: 'Limpiar' }).click();
  await expect(page.getByRole('button', { name: 'Filtrar', exact: true })).toBeVisible();
});
