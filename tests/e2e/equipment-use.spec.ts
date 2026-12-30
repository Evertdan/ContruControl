import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const [digger, truck, project, structure] = ['e0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001'];
const change = (type: string, record: { id: string } & Record<string, unknown>) => ({ type, id: record.id, operation: 'upsert', record });
const machine = { id: digger, name: 'Retroexcavadora', status: 'active', ownership: 'owned', meter_unit: 'hours', meter_value: '2500', project_id: project, archived_at: null, failures: [], hourly_cost: { base_cents: 250_00 } };
const changes = [
  change('equipment', machine), change('equipment', { ...machine, id: truck, name: 'Camioneta', meter_unit: 'km', meter_value: '85000', hourly_cost: { base_cents: null } }),
  change('project', { id: project, name: 'Casa García', status: 'active' }), change('budget', { id: project, categories: [{ id: structure, name: 'Estructura' }] }),
];
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, id: string) {
  const phone = { isOffline: false, sent: [] as Record<string, unknown>[], events: [] as Record<string, unknown>[] };
  await page.clock.setFixedTime(new Date('2026-01-27T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'admin', project_ids: [project], limits: {} } } }));
  await page.route('**/api/sync/pull**', (route) => (phone.isOffline ? route.abort() : route.fulfill({ json: { changes, next_cursor: 'c1', has_more: false, project_ids: [project], is_first: true } })));
  await page.route('**/api/sync/push', (route) => {
    if (phone.isOffline) return route.abort();
    const { operations } = route.request().postDataJSON() as { operations: { id: string; payload: Record<string, unknown> }[] };
    phone.sent.push(...operations.map(({ payload }) => payload));
    return route.fulfill({ json: { results: operations.map(({ id: one }) => ({ id: one, status: 'applied', record: { id: 'v1' } })) } });
  });
  await page.route('**/api/equipment/*/events', (route) => {
    phone.events.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: { id } });
  });
  await page.goto(`/equipos/uso?equipo=${id}`);
  return phone;
}

test('eight hours of a machine that costs $250 charge $2,000 to the project', async ({ page }) => {
  const phone = await open(page, digger);
  await expect(page.getByLabel('Contador inicial')).toHaveValue('2500');
  await page.getByLabel('Contador final').fill('2,490');
  await page.getByRole('button', { name: 'Guardar uso' }).click();
  await expect(page.getByText('Debe marcar más que al empezar.')).toBeVisible();
  await page.getByLabel('Contador final').fill('2,508');
  await page.getByLabel('Partida').selectOption('Estructura');
  await expect(page.getByText('$2,000.00')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Guardar uso' }).click();
  await expect(page.getByText('La ficha del equipo ya se actualizó.')).toBeVisible();
  expect(phone.sent).toEqual([{ id: expect.any(String), type: 'usage', equipment_id: digger, meter_start: '2500', meter_value: '2508', occurred_on: '2026-01-27', project_id: project, budget_category_id: structure }]);
});

test('one in kilometers asks for its hours, and is kept without a signal', async ({ page }) => {
  const phone = await open(page, truck);
  await page.getByLabel('Contador final').fill('85120');
  await page.getByRole('button', { name: 'Guardar uso' }).click();
  await expect(page.getByText('Escribe cuántas horas trabajó.')).toBeVisible();
  await page.getByLabel('Horas que trabajó').fill('3');
  await expect(page.getByText(/no tiene costo por hora/)).toBeVisible();
  phone.isOffline = true;
  await page.getByRole('button', { name: 'Guardar uso' }).click();
  await expect(page.getByText('Guardado en este dispositivo. Se sube solo al volver la señal.')).toBeVisible();
});

test('fuel is one expense of the project', async ({ page }) => {
  const phone = await open(page, digger);
  await page.getByLabel('Combustible').check();
  await page.getByRole('button', { name: 'Guardar combustible' }).click();
  await expect(page.getByText('Escribe cuánto pagaste.')).toBeVisible();
  await page.getByLabel('Litros').fill('200');
  await page.getByLabel('¿Cuánto pagaste?').fill('5,600');
  await page.getByLabel('Tengo factura').check();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Guardar combustible' }).click();
  await expect(page.getByText('Combustible registrado')).toBeVisible();
  expect(phone.events).toEqual([{ id: expect.any(String), type: 'fuel', liters: '200', total_cents: 5_600_00, payment_method: 'cash', has_invoice: true, meter_value: '', occurred_on: '2026-01-27', project_id: project, budget_category_id: null }]);
});

test('the shortcut of the fuel opens its form', async ({ page }) => {
  await open(page, `${digger}&registro=combustible`);
  await expect(page.getByLabel('Combustible')).toBeChecked();
  await expect(page.getByRole('button', { name: 'Guardar combustible' })).toBeVisible();
});

test('«2,5» liters are two and a half, and the server answers for what cannot be read', async ({ page }) => {
  const phone = await open(page, `${digger}&registro=combustible`);
  await page.getByLabel('¿Cuánto pagaste?').fill('70');
  await page.getByLabel('Litros').fill('1,2,3');
  await page.getByLabel('Contador').fill('2,502.5');
  await page.getByRole('button', { name: 'Guardar combustible' }).click();
  await expect(page.getByText('Combustible registrado')).toBeVisible();
  await page.goto(`/equipos/uso?equipo=${digger}&registro=combustible`);
  await page.getByLabel('¿Cuánto pagaste?').fill('70');
  await page.getByLabel('Litros').fill('2,5');
  await page.getByRole('button', { name: 'Guardar combustible' }).click();
  await expect(page.getByText('Combustible registrado')).toBeVisible();
  expect(phone.events).toMatchObject([{ liters: '1,2,3', meter_value: '2502.5' }, { liters: '2.5', meter_value: '' }]);
});

test('without a project the use is charged to none', async ({ page }) => {
  const phone = await open(page, digger);
  await page.getByLabel('Contador final').fill('2502,5');
  await expect(page.getByText('Cargo a la obra: $625.00')).toBeVisible();
  await page.getByLabel('Obra', { exact: true }).selectOption('Sin obra');
  await expect(page.getByText('2.5 h × $250.00 = $625.00. Sin obra, no se carga a ninguna.')).toBeVisible();
  await expect(page.getByText('Cargo a la obra')).toHaveCount(0);
  await page.getByRole('button', { name: 'Guardar uso' }).click();
  await expect(page.getByText('La ficha del equipo ya se actualizó.')).toBeVisible();
  expect(phone.sent).toMatchObject([{ meter_value: '2502.5', project_id: null }]);
});
