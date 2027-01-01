import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';

const [digger, truck, project, structure] = ['e0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001'];
const change = (type: string, record: { id: string } & Record<string, unknown>) => ({ type, id: record.id, operation: 'upsert', record });
const machine = { id: digger, name: 'Retroexcavadora', status: 'active', ownership: 'owned', meter_unit: 'hours', meter_value: '2500', project_id: project, archived_at: null, failures: [], hourly_cost: { base_cents: 250_00 } };
const changes = [
  change('equipment', machine), change('equipment', { ...machine, id: truck, name: 'Camioneta', meter_unit: 'km', meter_value: '85000', hourly_cost: { base_cents: null } }),
  change('project', { id: project, name: 'Casa García', status: 'active' }), change('budget', { id: project, categories: [{ id: structure, name: 'Estructura' }] }),
];
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

const footer = (page: Page) => page.getByRole('region', { name: 'Acción principal' });
/** Both say what they save on a phone; a desktop only says «Registrar», beside «Cancelar». */
const save = (page: Page, isMobile: boolean, what = 'Guardar uso') => page.getByRole('button', { name: isMobile ? what : 'Registrar', exact: true });
const top = async (one: Locator) => (await one.boundingBox())!.y;
/** How far the words of an option are from its middle: its hidden radio takes no room. */
const offCenter = (option: Locator) => option.evaluate((label) => {
  const words = document.createRange();
  words.selectNode(label.lastChild!);
  const [text, box] = [words.getBoundingClientRect(), label.getBoundingClientRect()];
  return Math.abs(text.left + text.right - box.left - box.right) / 2;
});

async function open(page: Page, id: string, role = 'admin', where: string | null = project) {
  const phone = { isOffline: false, sent: [] as Record<string, unknown>[], events: [] as Record<string, unknown>[] };
  await page.clock.setFixedTime(new Date('2026-01-27T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [project], limits: {} } } }));
  await page.route('**/api/sync/pull**', (route) => (phone.isOffline ? route.abort() : route.fulfill({ json: { changes: changes.map((one) => (one.type === 'equipment' ? { ...one, record: { ...one.record, project_id: where } } : one)), next_cursor: 'c1', has_more: false, project_ids: [project], is_first: true } })));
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

test('eight hours of a machine that costs $250 charge $2,000 to the project', async ({ page, isMobile }) => {
  const phone = await open(page, digger);
  await expect(page.getByLabel('Contador inicial')).toHaveValue('2,500');
  await expect(async () => expect(await top(page.getByLabel('Contador final'))).toBe(await top(page.getByLabel('Contador inicial')))).toPass({ timeout: 20_000 });
  await expect(async () => expect(await top(page.getByText('Combustible', { exact: true }))).toBe(await top(page.getByText('Horas de uso', { exact: true })))).toPass({ timeout: 20_000 });
  expect(await offCenter(page.locator('label').filter({ hasText: 'Horas de uso' }))).toBeLessThan(1);
  if (isMobile) {
    await expect(footer(page).getByRole('button', { name: 'Guardar uso' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Cancelar' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Foto del contador' })).toBeVisible();
  } else await expect(page.getByRole('link', { name: 'Cancelar' })).toHaveAttribute('href', `/equipos/${digger}`);
  await page.getByLabel('Contador final').fill('2,490');
  await save(page, isMobile).click();
  await expect(page.getByText('Debe marcar más que al empezar.')).toBeVisible();
  await page.getByLabel('Contador final').fill('2,508');
  await page.getByLabel('Partida').selectOption('Estructura');
  const card = page.getByRole('status').filter({ hasText: 'la obra' });
  await expect(card.locator('dl > div')).toHaveText(isMobile ? ['Cargo a la obra$2,000.00'] : ['Horas8', 'Costo para la obra$2,000.00']);
  await expect(card).toContainText(isMobile ? '8 h × $250.00' : '8 h × $250.00, solo el equipo.');
  await expect(card).toContainText('El operador se carga en la prenómina y el diésel, al registrarlo.');
  // The charge comes right after the counters, as designed; the date, which the design lacks, at the end.
  expect(await top(page.getByLabel('Fecha'))).toBeGreaterThan(await top(card));
  expect(await violations(page)).toEqual([]);
  await save(page, isMobile).click();
  await expect(page.getByText('La ficha del equipo ya se actualizó.')).toBeVisible();
  expect(phone.sent).toEqual([{ id: expect.any(String), type: 'usage', equipment_id: digger, meter_start: '2500', meter_value: '2508', occurred_on: '2026-01-27', project_id: project, budget_category_id: structure }]);
});

test('one in kilometers asks for its hours, and is kept without a signal', async ({ page, isMobile }) => {
  const phone = await open(page, truck);
  await expect(page.getByLabel('Contador inicial')).toHaveValue('85,000');
  await page.getByLabel('Contador final').fill('85120');
  await save(page, isMobile).click();
  await expect(page.getByText('Escribe cuántas horas trabajó.')).toBeVisible();
  await page.getByLabel('Horas que trabajó').fill('3');
  await expect(page.getByText(/no tiene costo por hora/)).toBeVisible();
  phone.isOffline = true;
  await save(page, isMobile).click();
  await expect(page.getByText('Guardado en este dispositivo. Se sube solo al volver la señal.')).toBeVisible();
});

test('fuel is one expense of the project', async ({ page, isMobile }) => {
  const phone = await open(page, digger);
  await page.getByLabel('Combustible').check();
  await expect(async () => expect(await top(page.getByLabel('¿Cuánto pagaste?'))).toBe(await top(page.getByLabel('Litros')))).toPass({ timeout: 20_000 });
  if (isMobile) await expect(footer(page).getByRole('button', { name: 'Guardar combustible' })).toBeVisible();
  else await expect(page.getByRole('link', { name: 'Cancelar' })).toBeVisible();
  await save(page, isMobile, 'Guardar combustible').click();
  await expect(page.getByText('Escribe cuánto pagaste.')).toBeVisible();
  await page.getByLabel('Litros').fill('200');
  await page.getByLabel('¿Cuánto pagaste?').fill('5,600');
  await page.getByLabel('Tengo factura').check();
  expect(await violations(page)).toEqual([]);
  await save(page, isMobile, 'Guardar combustible').click();
  await expect(page.getByText('Combustible registrado')).toBeVisible();
  await expect(page.getByText('Quedó como un gasto de «Combustible»', { exact: false })).toBeVisible();
  expect(phone.events).toEqual([{ id: expect.any(String), type: 'fuel', liters: '200', total_cents: 5_600_00, payment_method: 'cash', has_invoice: true, meter_value: '', occurred_on: '2026-01-27', project_id: project, budget_category_id: null }]);
});

test('the shortcut of the fuel opens its form', async ({ page, isMobile }) => {
  await open(page, `${digger}&registro=combustible`);
  await expect(page.getByLabel('Combustible')).toBeChecked();
  await expect(save(page, isMobile, 'Guardar combustible')).toBeVisible();
});

test('«2,5» liters are two and a half, and the server answers for what cannot be read', async ({ page, isMobile }) => {
  const phone = await open(page, `${digger}&registro=combustible`);
  await page.getByLabel('¿Cuánto pagaste?').fill('70');
  await page.getByLabel('Litros').fill('1,2,3');
  await page.getByLabel('Contador').fill('2,502.5');
  await save(page, isMobile, 'Guardar combustible').click();
  await expect(page.getByText('Combustible registrado')).toBeVisible();
  await page.goto(`/equipos/uso?equipo=${digger}&registro=combustible`);
  await page.getByLabel('¿Cuánto pagaste?').fill('70');
  await page.getByLabel('Litros').fill('2,5');
  await save(page, isMobile, 'Guardar combustible').click();
  await expect(page.getByText('Combustible registrado')).toBeVisible();
  expect(phone.events).toMatchObject([{ liters: '1,2,3', meter_value: '2502.5' }, { liters: '2.5', meter_value: '' }]);
});

test('without a project the use is charged to none', async ({ page, isMobile }) => {
  const phone = await open(page, digger);
  await page.getByLabel('Contador final').fill('2502,5');
  const charged = page.getByText(isMobile ? 'Cargo a la obra' : 'Costo para la obra');
  await expect(charged).toBeVisible();
  await expect(page.getByText('$625.00')).toBeVisible();
  await page.getByLabel('Obra', { exact: true }).selectOption('Sin obra');
  await expect(page.getByText('2.5 h × $250.00 = $625.00. Sin obra, no se carga a ninguna.')).toBeVisible();
  await expect(charged).toHaveCount(0);
  await save(page, isMobile).click();
  await expect(page.getByText('La ficha del equipo ya se actualizó.')).toBeVisible();
  expect(phone.sent).toMatchObject([{ meter_value: '2502.5', project_id: null }]);
});

test('only an admin is offered «Sin obra» for a machine that has one', async ({ page }) => {
  await open(page, digger, 'resident');
  const where = page.getByLabel('Obra', { exact: true });
  for (const kind of ['Horas de uso', 'Combustible']) {
    await page.getByLabel(kind, { exact: true }).check();
    await expect(where.getByRole('option')).toHaveText(['Casa García']);
    await expect(page.getByText('Solo un Admin puede registrarlo sin obra.')).toBeVisible();
  }
  expect(await violations(page)).toEqual([]);
});

test('a machine without a project keeps «Sin obra» for everybody', async ({ page }) => {
  await open(page, digger, 'manager', null);
  await expect(page.getByLabel('Obra', { exact: true }).getByRole('option')).toHaveText(['Sin obra', 'Casa García']);
  await expect(page.getByText('Solo un Admin puede registrarlo sin obra.')).toHaveCount(0);
});

test('hours refused without a project are sent to the one of the machine', async ({ page, isMobile }) => {
  const phone = await open(page, digger, 'manager', null);
  await page.getByLabel('Contador final').fill('2508');
  const reason = 'Este equipo está asignado a una obra. Solo un Admin registra su uso sin obra.';
  let isRefusing = true;
  await page.route('**/api/sync/push', (route) => {
    if (!isRefusing) return route.fallback();
    const { operations } = route.request().postDataJSON() as { operations: { id: string }[] };
    return route.fulfill({ json: { results: operations.map(({ id }) => ({ id, status: 'rejected', error: { code: 'VALIDATION_FAILED', message: reason, fields: { project_id: 'Elige la obra donde trabajó.' } } })) } });
  });
  await save(page, isMobile).click();
  await page.getByRole('link', { name: 'Ver qué hacer' }).click();
  await expect(page.getByText(reason)).toBeVisible();
  expect(await violations(page)).toEqual([]);
  isRefusing = false;
  await page.getByRole('button', { name: 'Registrar en su obra: Uso de equipo' }).click();
  await expect(page.getByText('Todo está al día')).toBeVisible();
  expect(phone.sent).toEqual([{ id: expect.any(String), type: 'usage', equipment_id: digger, meter_start: '2500', meter_value: '2508', occurred_on: '2026-01-27', budget_category_id: null }]);
});
