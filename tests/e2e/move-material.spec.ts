import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const [material, rod] = ['50000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002'];
const [garcia, central, project, structure] = ['c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001'];
const change = (type: string, record: { id: string }) => ({ type, id: record.id, operation: 'upsert', record });
const changes = [
  change('place', { id: central, name: 'Bodega central', kind: 'warehouse', project_id: null, archived_at: null } as { id: string }),
  change('place', { id: garcia, name: 'Casa García', kind: 'project', project_id: project, archived_at: null } as { id: string }),
  change('material', { id: material, name: 'Cemento gris 50 kg', unit: 'bultos', category: null, archived_at: null, places: [{ location_id: central, quantity: '40', minimum_quantity: null }, { location_id: garcia, quantity: '12', minimum_quantity: '30', budget_category_id: structure }] } as { id: string }),
  change('material', { id: rod, name: 'Varilla', unit: 'pza', category: null, archived_at: null, places: [{ location_id: garcia, quantity: '35', minimum_quantity: '30' }] } as { id: string }),
  change('budget', { id: project, categories: [{ id: structure, name: 'Estructura' }] } as { id: string }),
];

async function open(page: Page, path: string) {
  const phone = { isOffline: false, refuse: false, sent: [] as Record<string, unknown>[] };
  await page.clock.setFixedTime(new Date('2026-01-27T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'resident', project_ids: [project], limits: {} } } }));
  await page.route('**/api/sync/pull**', (route) => (phone.isOffline ? route.abort() : route.fulfill({ json: { changes, next_cursor: 'c1', has_more: false, project_ids: [project], is_first: true } })));
  await page.route('**/api/sync/push', (route) => {
    if (phone.isOffline) return route.abort();
    const { operations } = route.request().postDataJSON() as { operations: { id: string; payload: Record<string, unknown> }[] };
    phone.sent.push(...operations.map(({ payload }) => payload));
    return route.fulfill({ json: { results: operations.map(({ id }) => (phone.refuse ? { id, status: 'rejected', error: { code: 'INVALID_TRANSITION', message: 'Esta obra está detenida.' } } : { id, status: 'applied', record: { id: 'v1' } })) } });
  });
  await page.route('**/api/assets?*', (route) => route.fulfill({ json: { data: new URL(route.request().url()).searchParams.get('location_id') === central ? [{ id: 't1', name: 'Vibrador de concreto', code: 'HER-0001', status: 'available' }, { id: 't2', name: 'Rotomartillo', code: 'HER-0002', status: 'in_repair' }] : [], next_cursor: null } }));
  await page.goto(path);
  return phone;
}

test('material is used without a signal, and warns when it goes under its minimum', async ({ page }) => {
  const phone = await open(page, `/inventario/usar?material=${material}`);
  await expect(page.getByLabel('Material')).toHaveValue(material);
  await expect(page.getByText('Hay 12 en Casa García.')).toBeVisible();
  await page.getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(page.getByText('Escribe una cantidad mayor a cero.')).toBeVisible();
  await page.getByLabel('Cantidad').fill('4');
  await page.getByLabel('Partida').selectOption('Estructura');
  await expect(page.getByText('Quedarán 8 bultos, menos que el mínimo de 30.')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  phone.isOffline = true;
  await page.getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(page.getByText('Guardado en este dispositivo. El inventario se actualiza al subirlo.')).toBeVisible();
});

test('a transfer says who carries it and how each place ends', async ({ page, isMobile }) => {
  const phone = await open(page, `/inventario/trasladar?material=${material}`);
  const [from, to] = [page.getByLabel(isMobile ? 'De' : 'Sale de', { exact: true }), page.getByLabel(isMobile ? 'A' : 'Llega a', { exact: true })];
  const send = page.getByRole('button', { name: isMobile ? 'Registrar traslado' : 'Trasladar', exact: true });
  await from.selectOption(central);
  const tools = page.getByRole('region', { name: 'Herramienta en Bodega central' });
  await expect(tools.getByRole('link', { name: 'Vibrador de concreto' })).toHaveAttribute('href', '/inventario/herramienta/t1');
  await expect(tools.getByRole('link', { name: 'Rotomartillo' })).toHaveCount(0);
  await to.selectOption(central);
  await page.getByLabel('Cantidad').fill('20');
  await send.click();
  await expect(page.getByText('Elige un lugar distinto.')).toBeVisible();
  await expect(page.getByText('Escribe quién lo lleva.')).toBeVisible();
  await to.selectOption(garcia);
  await page.getByLabel('Quién lo lleva').fill('Beto');
  if (isMobile) await expect(page.locator('dl > div')).toHaveText(['Bodega central queda con20 bultos', 'Casa García queda con32 bultos']);
  else await expect(page.getByText('Casa García quedará con 32 bultos, arriba del mínimo de 30.')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await send.click();
  await expect(page.getByText('El inventario ya se actualizó.')).toBeVisible();
  expect(phone.sent).toEqual([{ id: expect.any(String), type: 'transfer', material_id: material, quantity: '20', from_location_id: central, to_location_id: garcia, carried_by: 'Beto', occurred_on: '2026-01-27', budget_category_id: null }]);
});

test('what leaves a project suggests the line where it was charged, and another one can be chosen', async ({ page, isMobile }) => {
  const phone = await open(page, `/inventario/trasladar?material=${material}`);
  const from = page.getByLabel(isMobile ? 'De' : 'Sale de', { exact: true });
  const line = page.getByLabel('Partida de donde sale (opcional)');
  await from.selectOption(central);
  await expect(line).toHaveCount(0);
  await from.selectOption(garcia);
  await expect(line.locator('option:checked')).toHaveText('Estructura');
  await page.getByLabel(isMobile ? 'Qué se mueve' : 'Material', { exact: true }).selectOption(rod);
  await expect(line.locator('option:checked')).toHaveText('Sin partida');
  await page.getByLabel(isMobile ? 'Qué se mueve' : 'Material', { exact: true }).selectOption(material);
  await line.selectOption('Sin partida');
  await line.selectOption('Estructura');
  await page.getByLabel(isMobile ? 'A' : 'Llega a', { exact: true }).selectOption(central);
  await page.getByLabel('Cantidad').fill('2');
  await page.getByLabel('Quién lo lleva').fill('Beto');
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await page.getByRole('button', { name: isMobile ? 'Registrar traslado' : 'Trasladar', exact: true }).click();
  await expect(page.getByText('El inventario ya se actualizó.')).toBeVisible();
  expect(phone.sent).toMatchObject([{ type: 'transfer', from_location_id: garcia, from_budget_category_id: structure, budget_category_id: null }]);
});

test('more than what there is can be saved, and a refusal says what to do', async ({ page }) => {
  const phone = await open(page, `/inventario/usar?material=${material}`);
  phone.refuse = true;
  await page.getByLabel('Cantidad').fill('15');
  await expect(page.getByText('Casa García quedaría con -3 bultos. Puedes guardarlo; después revisa qué falta registrar.')).toBeVisible();
  await page.getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(page.getByText('Esta obra está detenida. Sigue guardado en este dispositivo.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver qué hacer' })).toHaveAttribute('href', '/pendientes');
});

test('«2,5» is two and a half, and what cannot be read is not saved', async ({ page }) => {
  const phone = await open(page, `/inventario/usar?material=${material}`);
  await page.getByLabel('Cantidad').fill('1,2,3');
  await page.getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(page.getByText('Escribe una cantidad mayor a cero.')).toBeVisible();
  await page.getByLabel('Cantidad').fill('2,5');
  await expect(page.getByText('Quedarán 9.5 bultos, menos que el mínimo de 30.')).toBeVisible();
  await page.getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(page.getByText('El inventario ya se actualizó.')).toBeVisible();
  expect(phone.sent).toMatchObject([{ type: 'consumption', quantity: '2.5' }]);
});

test('reaching the minimum warns, as in the list', async ({ page }) => {
  await open(page, `/inventario/usar?material=${rod}`);
  await page.getByLabel('Cantidad').fill('4');
  await expect(page.getByText('Quedarán 31 pza.')).toBeVisible();
  await page.getByLabel('Cantidad').fill('5');
  await expect(page.getByText('Quedarán 30 pza, justo el mínimo.')).toBeVisible();
});

test('the transfer is drawn as designed', async ({ page, isMobile }) => {
  await open(page, `/inventario/trasladar?material=${material}`);
  const title = isMobile ? 'Trasladar' : 'Trasladar material';
  await expect(page.getByRole('heading', { level: 1, name: title, exact: true }).filter({ visible: true })).toBeVisible();
  await expect(page.getByLabel(isMobile ? 'Qué se mueve' : 'Material', { exact: true })).toHaveValue(material);
  const from = page.getByLabel(isMobile ? 'De' : 'Sale de', { exact: true });
  await from.selectOption(central);
  await expect(from.locator('option:checked')).toHaveText(isMobile ? 'Bodega central, hay 40' : 'Bodega central');
  await expect(page.getByText('Hay 40 en Bodega central.')).toHaveCount(isMobile ? 0 : 1);
  await expect(page.getByLabel('Cantidad, bultos')).toBeVisible();
  const footer = page.getByRole('region', { name: 'Acción principal' });
  if (isMobile) return expect(footer.getByRole('button', { name: 'Registrar traslado' })).toBeVisible();
  await expect(footer).toBeHidden();
  const [out, into] = [(await from.boundingBox())!, (await page.getByLabel('Llega a', { exact: true }).boundingBox())!];
  expect(into.y).toBe(out.y);
  await expect(page.getByRole('link', { name: 'Cancelar' })).toHaveAttribute('href', `/inventario/${material}`);
});

test('the use of material is drawn as designed', async ({ page, isMobile }) => {
  await open(page, `/inventario/usar?material=${material}`);
  await expect(page.getByLabel('Cantidad, bultos')).toBeVisible();
  await expect(page.getByLabel('Partida', { exact: true })).toBeVisible();
  // With one work there is nothing to choose: the hint says which one.
  await expect(page.getByLabel('Obra')).toHaveCount(0);
  const actions = isMobile ? page.getByRole('region', { name: 'Acción principal' }) : page.locator('form');
  const [cancel, save] = [actions.getByRole('link', { name: 'Cancelar' }), actions.getByRole('button', { name: 'Registrar', exact: true })];
  await expect(cancel).toHaveAttribute('href', `/inventario/${material}`);
  await expect(async () => expect((await save.boundingBox())!.y).toBe((await cancel.boundingBox())!.y)).toPass({ timeout: 20_000 });
});

const movement = { material_id: material, material: 'Cemento gris 50 kg', unit: 'bultos', occurred_on: '2026-01-26', reason: null, author: 'Luis', from_location_id: null, from_name: null, to_location_id: garcia, to_name: 'Casa García', order_id: 'o1', order_folio: 'PED-2026-0041' };

async function openMovements(page: Page) {
  const asked: string[] = [];
  await page.route('**/api/inventory/locations?*', (route) => route.fulfill({ json: { data: [], next_cursor: null } }));
  await page.route('**/api/inventory/stock?*', (route) => route.fulfill({ json: { data: [], next_cursor: null, places: [] } }));
  await page.route('**/api/inventory/movements?*', (route) => { asked.push(new URL(route.request().url()).search); return route.fulfill({ json: { data: [{ ...movement, id: 'v1', type: 'reception', quantity: '50' }], next_cursor: null } }); });
  await open(page, '/inventario/movimientos');
  return asked;
}

test('the movements are drawn as designed', async ({ page, isMobile }) => {
  const asked = await openMovements(page);
  const sections = page.getByRole('navigation', { name: 'Inventario' });
  if (isMobile) {
    const row = page.getByRole('list', { name: 'Movimientos del 26 ene 2026' }).getByRole('listitem');
    await expect(row.locator('.cc-thumb')).toBeVisible();
    await expect(row.getByText('Cemento gris 50 kg, +50 bultos')).toBeVisible();
    await expect(row.getByText('Casa García · PED-2026-0041 · Luis')).toBeVisible();
    await expect(row.getByText('Entrada', { exact: true })).toBeVisible();
    await expect(sections).toBeVisible();
    const filter = page.getByRole('button', { name: 'Filtrar', exact: true });
    await expect(filter).toHaveText('');
    await expect(filter.locator('svg')).toBeVisible();
  } else {
    await expect(page.getByRole('heading', { level: 1, name: 'Movimientos' }).filter({ visible: true })).toBeVisible();
    await expect(sections).toBeHidden();
    await expect(page.getByRole('link', { name: 'Volver al inventario' })).toHaveAttribute('href', '/inventario');
    await expect(page.getByRole('table', { name: 'Lista' }).locator('.cc-thumb')).toBeVisible();
    const views = page.getByRole('group', { name: 'Tipo' });
    await expect(views.getByRole('button')).toHaveText(['Todos', 'Entradas', 'Salidas', 'Traslados']);
    await views.getByRole('button', { name: 'Salidas' }).click();
    await expect.poll(() => asked.at(-1)).toBe('?view=out');
    await expect(views.getByRole('button', { name: 'Salidas' })).toHaveAttribute('aria-pressed', 'true');
  }
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
});

test('the types of the filter go two by two', async ({ page }) => {
  await openMovements(page);
  await page.getByRole('button', { name: 'Filtrar' }).click();
  const sheet = page.getByRole('dialog', { name: 'Filtrar movimientos' });
  const box = async (name: string) => (await sheet.locator('label', { hasText: name }).boundingBox())!;
  const [all, entries, exits] = [await box('Todos'), await box('Entradas'), await box('Salidas')];
  expect(entries.y).toBe(all.y);
  expect(exits.y).toBeGreaterThan(all.y);
});
