import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const [material, rod] = ['50000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002'];
const [garcia, central, project, structure] = ['c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001'];
const change = (type: string, record: { id: string }) => ({ type, id: record.id, operation: 'upsert', record });
const changes = [
  change('place', { id: central, name: 'Bodega central', kind: 'warehouse', project_id: null, archived_at: null } as { id: string }),
  change('place', { id: garcia, name: 'Casa García', kind: 'project', project_id: project, archived_at: null } as { id: string }),
  change('material', { id: material, name: 'Cemento gris 50 kg', unit: 'bultos', category: null, archived_at: null, places: [{ location_id: central, quantity: '40', minimum_quantity: null }, { location_id: garcia, quantity: '12', minimum_quantity: '30' }] } as { id: string }),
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
  await expect(page.getByText('Hay 12 bultos.')).toBeVisible();
  await page.getByRole('button', { name: 'Registrar uso' }).click();
  await expect(page.getByText('Escribe una cantidad mayor a cero.')).toBeVisible();
  await page.getByLabel('Cantidad').fill('4');
  await page.getByLabel('Partida').selectOption('Estructura');
  await expect(page.getByText('Casa García queda con 8 bultos, menos que el mínimo de 30.')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  phone.isOffline = true;
  await page.getByRole('button', { name: 'Registrar uso' }).click();
  await expect(page.getByText('Guardado en este dispositivo. El inventario se actualiza al subirlo.')).toBeVisible();
});

test('a transfer says who carries it and how each place ends', async ({ page }) => {
  const phone = await open(page, `/inventario/trasladar?material=${material}`);
  await page.getByLabel('De', { exact: true }).selectOption('Bodega central');
  const tools = page.getByRole('region', { name: 'Herramienta en Bodega central' });
  await expect(tools.getByRole('link', { name: 'Vibrador de concreto' })).toHaveAttribute('href', '/inventario/herramienta/t1');
  await expect(tools.getByRole('link', { name: 'Rotomartillo' })).toHaveCount(0);
  await page.getByLabel('A', { exact: true }).selectOption('Bodega central');
  await page.getByLabel('Cantidad').fill('20');
  await page.getByRole('button', { name: 'Registrar traslado' }).click();
  await expect(page.getByText('Elige un lugar distinto.')).toBeVisible();
  await expect(page.getByText('Escribe quién lo lleva.')).toBeVisible();
  await page.getByLabel('A', { exact: true }).selectOption('Casa García');
  await page.getByLabel('Quién lo lleva').fill('Beto');
  await expect(page.getByText('Bodega central queda con 20 bultos. Casa García queda con 32 bultos.')).toBeVisible();
  await page.getByRole('button', { name: 'Registrar traslado' }).click();
  await expect(page.getByText('El inventario ya se actualizó.')).toBeVisible();
  expect(phone.sent).toEqual([{ id: expect.any(String), type: 'transfer', material_id: material, quantity: '20', from_location_id: central, to_location_id: garcia, carried_by: 'Beto', occurred_on: '2026-01-27', budget_category_id: null }]);
});

test('more than what there is can be saved, and a refusal says what to do', async ({ page }) => {
  const phone = await open(page, `/inventario/usar?material=${material}`);
  phone.refuse = true;
  await page.getByLabel('Cantidad').fill('15');
  await expect(page.getByText('Casa García quedaría con -3 bultos. Puedes guardarlo; después revisa qué falta registrar.')).toBeVisible();
  await page.getByRole('button', { name: 'Registrar uso' }).click();
  await expect(page.getByText('Esta obra está detenida. Sigue guardado en este dispositivo.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver qué hacer' })).toHaveAttribute('href', '/pendientes');
});

test('«2,5» is two and a half, and what cannot be read is not saved', async ({ page }) => {
  const phone = await open(page, `/inventario/usar?material=${material}`);
  await page.getByLabel('Cantidad').fill('1,2,3');
  await page.getByRole('button', { name: 'Registrar uso' }).click();
  await expect(page.getByText('Escribe una cantidad mayor a cero.')).toBeVisible();
  await page.getByLabel('Cantidad').fill('2,5');
  await expect(page.getByText('Casa García queda con 9.5 bultos')).toBeVisible();
  await page.getByRole('button', { name: 'Registrar uso' }).click();
  await expect(page.getByText('El inventario ya se actualizó.')).toBeVisible();
  expect(phone.sent).toMatchObject([{ type: 'consumption', quantity: '2.5' }]);
});

test('reaching the minimum warns, as in the list', async ({ page }) => {
  await open(page, `/inventario/usar?material=${rod}`);
  await page.getByLabel('Cantidad').fill('4');
  await expect(page.getByText('Casa García queda con 31 pza.')).toBeVisible();
  await page.getByLabel('Cantidad').fill('5');
  await expect(page.getByText('Casa García queda con 30 pza, justo el mínimo.')).toBeVisible();
});
