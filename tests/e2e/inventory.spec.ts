import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const [garcia, central] = ['c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002'];
const places = [{ id: central, name: 'Bodega central', kind: 'warehouse', project_id: null }, { id: garcia, name: 'Casa García', kind: 'project', project_id: 'p1' }];
const level = (location_id: string, name: string, quantity: string, minimum_quantity: string | null, status: string) => ({ location_id, name, kind: name.includes('Bodega') ? 'warehouse' : 'project', quantity, minimum_quantity, status });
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
const tool = (id: string, name: string, value_cents: number, more: object) => ({ id, version: 1, code: `HER-${id}`, name, serial_number: null, value_cents, status: 'available', location_id: central, location: 'Bodega central', location_kind: 'warehouse', responsible_employee_id: null, responsible: null, since: '2026-01-26T12:00:00Z', rental: null, photo_id: null, ...more });
const tools = [tool('t1', 'Vibrador de concreto', 10_000_00, {}), tool('t2', 'Revolvedora 1 saco', 15_000_00, { status: 'in_use', location_id: garcia, location: 'Casa García', location_kind: 'project', responsible: 'Luis Hernández' })];
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, path: string, { isCostHidden = false, isEmpty = false, items = stock, cursor = null as string | null, spots = places, pieces = tools, toolCursor = null as string | null } = {}) {
  const asked: string[] = [];
  const shown = items.map(({ value_cents, ...one }) => ({ ...one, ...(!isCostHidden && { value_cents }) }));
  const totals = [{ location_id: central, name: 'Bodega central', value_cents: 7_400_00 }, { location_id: garcia, name: 'Casa García', value_cents: 3_620_00 }].map(({ value_cents, ...one }) => ({ ...one, ...(!isCostHidden && { value_cents }) }));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role: isCostHidden ? 'resident' : 'manager', project_ids: ['p1'], limits: {} } } }));
  await page.route('**/api/inventory/locations?*', (route) => route.fulfill({ json: { data: spots, next_cursor: null } }));
  // Like the server, a chosen place leaves only what is there.
  await page.route('**/api/inventory/stock?*', (route) => {
    const { search, searchParams } = new URL(route.request().url());
    asked.push(search);
    const at = searchParams.get('location_id');
    const data = !at ? shown : shown.flatMap((one) => { const here = one.places.filter(({ location_id }) => location_id === at); return here.length ? [{ ...one, quantity: here[0]!.quantity, places: here }] : []; });
    return route.fulfill({ json: { data: isEmpty ? [] : data, next_cursor: cursor, places: isEmpty ? [] : totals } });
  });
  await page.route('**/api/assets?*', (route) => { asked.push(`assets${new URL(route.request().url()).search}`); return route.fulfill({ json: { data: pieces.map(({ value_cents, ...one }) => ({ ...one, ...(!isCostHidden && { value_cents }) })), next_cursor: toolCursor } }); });
  await page.route('**/api/inventory/movements?*', (route) => { asked.push(new URL(route.request().url()).search); return route.fulfill({ json: { data: movements, next_cursor: null } }); });
  await page.goto(path);
  return asked;
}

async function choose(page: Page, isMobile: boolean, name: string) {
  if (isMobile) {
    await page.getByRole('button', { name: 'Elegir ubicación' }).click();
    await page.getByRole('dialog', { name: '¿Dónde?' }).getByRole('button', { name, exact: true }).click();
  } else await page.getByRole('group', { name: 'Ubicación' }).getByRole('button', { name, exact: true }).click();
}

test('each material says how much there is and which is running out', async ({ page, isMobile }) => {
  const asked = await open(page, '/inventario');
  await expect(page.getByText('Cemento gris 50 kg está en el mínimo o por debajo.')).toBeVisible();
  await expect(page.getByText('$11,020.00')).toBeVisible();
  const link = (name: string) => page.getByRole('link', { name, exact: true }).filter({ visible: true });
  await expect(link('Trasladar')).toHaveCount(1);
  await expect(link(isMobile ? 'Agregar material' : 'Agregar')).toHaveAttribute('href', '/inventario/nuevo');
  await expect(page.getByText('Bajo', { exact: true }).filter({ visible: true })).toHaveCount(1);
  expect(await violations(page)).toEqual([]);
  await choose(page, isMobile, 'Casa García');
  await expect(page.getByText('$3,620.00')).toBeVisible();
  await page.getByRole('button', { name: 'Por acabarse' }).click();
  await expect.poll(() => asked.at(-1)).toBe(`?location_id=${garcia}&low=true`);
});

test('the list is drawn as designed', async ({ page, isMobile }) => {
  const asked = await open(page, '/inventario');
  await expect(page.getByRole('navigation', { name: 'Inventario' }).getByRole('link', { name: 'Materiales' })).toHaveAttribute('aria-current', 'page');
  if (isMobile) {
    const list = page.getByRole('list', { name: 'Materiales' });
    await expect(list.getByText('Mínimo 30 en Casa García')).toBeVisible();
    await expect(list.locator('a > svg:first-child')).toHaveCount(2);
    const bottom = await list.boundingBox().then((box) => box!.y + box!.height);
    const [use, move, add] = await Promise.all(['Usar', 'Trasladar', 'Agregar material'].map(async (name) => (await page.getByRole('link', { name, exact: true }).filter({ visible: true }).boundingBox())!));
    expect(use!.y).toBeGreaterThan(bottom);
    expect(move!.y).toBe(use!.y);
    expect(add!.y).toBeGreaterThan(use!.y);
    await page.getByRole('button', { name: 'Elegir ubicación' }).click();
    const sheet = page.getByRole('dialog', { name: '¿Dónde?' });
    for (const name of ['Todas las ubicaciones', 'Bodega central', 'Casa García']) await expect(sheet.getByRole('button', { name, exact: true })).toBeVisible();
    expect(await violations(page)).toEqual([]);
    await sheet.getByRole('button', { name: 'Casa García', exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('banner').getByText('Casa García')).toBeVisible();
    await expect(list.getByText('Mínimo 30', { exact: true })).toBeVisible();
    // A phone does not ask for what only a desktop draws.
    expect(asked.filter((one) => one.startsWith('assets'))).toEqual([]);
    return;
  }
  const materials = page.getByRole('table', { name: 'Materiales' });
  await expect(materials.getByRole('columnheader')).toHaveText(['Material', 'Casa García', 'Bodega central', 'Mínimo en obra', 'Estado']);
  await expect(materials.getByRole('row', { name: /Grava/ }).getByRole('cell')).toHaveText(['Grava 3/4', '4 m³', '0 m³', '2', 'Suficiente']);
  const pills = page.getByRole('group', { name: 'Ubicación' });
  await expect(pills.getByRole('button')).toHaveText(['Todo', 'Bodega central', 'Casa García']);
  const [find, row] = [(await page.getByRole('searchbox', { name: 'Buscar material' }).boundingBox())!, (await pills.boundingBox())!];
  expect(row.x).toBeGreaterThan(find.x + find.width);
  expect(row.y).toBeLessThan(find.y + find.height);
  const owned = page.getByRole('table', { name: 'Herramienta' });
  await expect(owned.getByRole('row', { name: /Revolvedora/ }).getByRole('cell')).toHaveText([/Revolvedora 1 saco/, 'Casa García', 'Luis Hernández', '$15,000.00', 'En uso']);
  await expect(owned.locator('tfoot')).toContainText('$25,000.00');
  await expect(page.getByRole('link', { name: 'Ver movimientos' })).toHaveAttribute('href', '/inventario/movimientos');
  await choose(page, isMobile, 'Casa García');
  await expect(materials.getByRole('columnheader')).toHaveText(['Material', 'Casa García', 'Mínimo en obra', 'Estado']);
  await expect.poll(() => asked.filter((one) => one.startsWith('assets')).at(-1)).toBe(`assets?location_id=${garcia}`);
});

test('with many places it keeps a select and says where each one is', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a phone always chooses in the sheet');
  const spots = [1, 2, 3, 4, 5].map((n) => ({ id: `w${n}`, name: `Bodega ${n}`, kind: 'warehouse', project_id: null }));
  const spread = { ...stock[0]!, places: spots.slice(0, 4).map(({ id, name }) => level(id, name, '3', null, 'enough')) };
  await open(page, '/inventario', { spots, items: [spread], toolCursor: 'mas' });
  await expect(page.getByRole('combobox', { name: 'Ubicación' })).toBeVisible();
  const materials = page.getByRole('table', { name: 'Materiales' });
  await expect(materials.getByRole('columnheader')).toHaveText(['Material', 'Dónde hay', 'Hay', 'Estado']);
  await expect(materials.getByText('Bodega 4: 3 bultos')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Herramienta' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Herramienta' }).locator('tfoot')).toHaveCount(0);
});

test('long names overflow nothing and cover nothing', async ({ page, isMobile }) => {
  const long = 'Impermeabilizante'.repeat(5);
  const spots = [{ ...places[0]!, name: `Bodega ${long}` }, { ...places[1]!, name: `Casa ${long}` }];
  const items = [{ ...stock[0]!, name: long, quantity: '123456.75', places: [level(central, `Bodega ${long}`, '123450', '999999', 'low'), level(garcia, `Casa ${long}`, '6.75', null, 'enough')] }];
  await open(page, '/inventario', { spots, items, pieces: [tool('t1', long, 10_000_00, { location: long, responsible: long })] });
  const fits = () => page.evaluate(() => [document.documentElement, ...document.querySelectorAll('main .cc-card, main .cc-links a, dialog[open] button')].filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).map((one) => one.className));
  await expect(page.getByRole('link', { name: long }).filter({ visible: true }).first()).toBeVisible();
  expect(await fits()).toEqual([]);
  if (!isMobile) return;
  const row = page.getByRole('list', { name: 'Materiales' }).getByRole('link');
  const [name, quantity] = [(await row.locator('span').first().boundingBox())!, (await row.locator(':scope > strong').boundingBox())!];
  expect(name.x + name.width).toBeLessThanOrEqual(quantity.x);
  await page.getByRole('button', { name: 'Elegir ubicación' }).click();
  expect(await fits()).toEqual([]);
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
