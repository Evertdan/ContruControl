import { expect, type Locator, type Page, test } from '@playwright/test';
import { givesFocusBack, legible as violations } from './legible';

const digger = {
  id: 'q1', version: 4, archived_at: null, name: 'Retroexcavadora', kind: 'machinery', ownership: 'owned', status: 'active', meter_unit: 'hours', meter_value: '2990', next_maintenance_meter: '3000', monthly_hours: '160', maintenance_interval: '500', fuel_liters_per_hour: '7',
  operator_employee_id: null, operator: null, project_id: 'p1', project: 'Casa García', failures: [],
};

const top = async (one: Locator) => (await one.boundingBox())!.y;

async function open(page: Page, path: string, status = 'active', more = {}) {
  const server = { sent: [] as { path: string; body: Record<string, unknown> }[], problem: undefined as object | undefined };
  await page.clock.setFixedTime(new Date('2026-01-27T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'manager', project_ids: ['p1'], limits: {} } } }));
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [{ id: 'p1', name: 'Casa García' }, { id: 'p2', name: 'Remodelación López' }], next_cursor: null } }));
  await page.route(/\/api\/equipment/, (route) => {
    const request = route.request();
    if (request.method() === 'GET' && request.url().includes('/events')) return route.fulfill({ json: { data: [], next_cursor: null } });
    if (request.method() === 'GET') return route.fulfill({ json: { ...digger, status, ...more } });
    server.sent.push({ path: new URL(request.url()).pathname.replace('/api/equipment/q1/', ''), body: request.postDataJSON() });
    if (server.problem) return route.fulfill({ status: 409, json: { error: server.problem } });
    return route.fulfill({ status: 201, json: { ...digger, expense: { id: 't1', folio: 'GAS-2026-0010', status: 'approved' } } });
  });
  await page.goto(path);
  return server;
}

test('it goes to one project at a time, and says if somebody moved it first', async ({ page, isMobile }) => {
  const server = await open(page, '/equipos/q1');
  server.problem = { code: 'VERSION_CONFLICT', message: 'Alguien cambió este equipo.' };
  await page.getByRole('button', { name: 'Asignar', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Asignar a una obra' });
  await expect(sheet.getByText('Hoy está en Casa García.')).toBeVisible();
  // A phone closes it with its cross, as it was designed.
  await expect(sheet.getByRole('button', { name: 'Cancelar' })).toHaveCount(isMobile ? 0 : 1);
  await expect.poll(async () => (await top(sheet.getByLabel('Hasta'))) - (await top(sheet.getByLabel('Desde')))).toBe(0);
  await sheet.getByLabel('Nueva obra').selectOption('Remodelación López');
  await sheet.getByLabel('Hasta').fill('2026-02-28');
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Asignar equipo' }).click();
  await expect(sheet.getByText('Alguien cambió este equipo.')).toBeVisible();
  server.problem = undefined;
  await sheet.getByRole('button', { name: 'Asignar equipo' }).click();
  await expect(sheet).toHaveCount(0);
  expect(server.sent[1]).toEqual({ path: 'events', body: { id: server.sent[0]!.body.id, type: 'assignment', version: 4, project_id: 'p2', occurred_on: '2026-01-27', until_on: '2026-02-28' } });
});

test('it only passes to the states that follow, with a reason', async ({ page }) => {
  const server = await open(page, '/equipos/q1', 'maintenance');
  await givesFocusBack(page, page.getByRole('button', { name: 'Cambiar estado' }));
  await page.getByRole('button', { name: 'Cambiar estado' }).click();
  const sheet = page.getByRole('dialog', { name: 'Cambiar estado' });
  await expect(sheet.getByLabel(/Pasa a/).getByRole('option')).toHaveText(['Operando', 'Inactivo']);
  await sheet.getByLabel('Motivo').fill('Regresó del taller');
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Cambiar estado' }).click();
  await expect(sheet).toHaveCount(0);
  expect(server.sent).toEqual([{ path: 'status', body: { version: 4, status: 'active', reason: 'Regresó del taller' } }]);
});

test('a service says when the next one is due, and leaves its expense', async ({ page, isMobile }) => {
  const server = await open(page, '/equipos/q1/servicio');
  await expect(page.getByLabel('Contador')).toHaveValue('2,990');
  await expect(async () => expect(await top(page.getByLabel('Costo con IVA'))).toBe(await top(page.getByLabel('Contador')))).toPass({ timeout: 20_000 });
  await expect(async () => expect(await top(page.getByText('Reparación', { exact: true }))).toBe(await top(page.getByText('Preventivo', { exact: true })))).toPass({ timeout: 20_000 });
  if (isMobile) await expect(page.getByRole('region', { name: 'Acción principal' }).getByRole('button', { name: 'Guardar servicio' })).toBeVisible();
  else await expect(page.getByRole('link', { name: 'Cancelar' })).toHaveAttribute('href', '/equipos/q1');
  await page.getByLabel('Contador').fill('3,000');
  await expect(page.getByText('Vacío: 3,500 h.')).toBeVisible();
  await page.getByLabel('Qué se hizo').fill('Cambio de aceite y filtros');
  await page.getByLabel('Costo con IVA').fill('3500');
  await page.getByLabel('Tengo factura').check();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Guardar servicio' }).click();
  await expect(page.getByText('Su costo quedó como el gasto GAS-2026-0010.')).toBeVisible();
  expect(server.sent).toEqual([{ path: 'events', body: { id: expect.any(String), type: 'maintenance', service_type: 'preventive', description: 'Cambio de aceite y filtros', meter_value: '3000', next_meter: '', occurred_on: '2026-01-27', total_cents: 3_500_00, payment_method: 'cash', has_invoice: true } }]);
});

test('the next service of a vehicle is in kilometers, also with a decimal comma', async ({ page }) => {
  const server = await open(page, '/equipos/q1/servicio', 'active', { meter_unit: 'km' });
  await page.getByLabel('Contador').fill('3000,5');
  await expect(page.getByText('Vacío: 3,500.5 km.')).toBeVisible();
  await expect(page.getByLabel(/a las/)).toHaveCount(0);
  await page.getByLabel('Siguiente servicio a los').fill('3,400');
  await page.getByLabel('Qué se hizo').fill('Cambio de aceite');
  await page.getByRole('button', { name: 'Guardar servicio' }).click();
  await expect.poll(() => server.sent[0]?.body).toMatchObject({ meter_value: '3000.5', next_meter: '3400' });
});

test('when the project of that day is stopped, and only then, its cost goes to another one', async ({ page }) => {
  const server = await open(page, '/equipos/q1/servicio');
  const other = page.getByLabel('Cargar el costo a otra obra');
  const save = page.getByRole('button', { name: 'Guardar servicio' });
  const stopped = 'Esta obra está detenida. Solo acepta gastos hasta el día en que se detuvo.';
  await page.getByLabel('Qué se hizo').fill('Cambio de aceite');
  await page.getByLabel('Costo con IVA').fill('3500');
  await expect(other).toHaveCount(0);
  server.problem = { code: 'INVALID_TRANSITION', message: stopped, fields: { project_id: 'Elige otra obra.' } };
  await save.click();
  await expect(page.getByText(stopped)).toBeVisible();
  await expect(other).toBeVisible();
  expect(await violations(page)).toEqual([]);
  // Another day can be of another project, and without a cost there is nothing to charge.
  await page.getByLabel('Fecha').fill('2026-01-20');
  await expect(other).toHaveCount(0);
  await save.click();
  await expect(other).toBeVisible();
  await page.getByLabel('Costo con IVA').fill('');
  await expect(other).toHaveCount(0);
  await page.getByLabel('Costo con IVA').fill('3500');
  await save.click();
  await expect(page.getByText('Elige otra obra.', { exact: true })).toBeVisible();
  expect(server.sent).toHaveLength(2);
  expect(server.sent[1]!.body).not.toHaveProperty('project_id');
  await other.selectOption('Remodelación López');
  server.problem = undefined;
  await save.click();
  await expect(page.getByText('Su costo quedó como el gasto GAS-2026-0010.')).toBeVisible();
  expect(server.sent[2]!.body).toEqual({ ...server.sent[1]!.body, project_id: 'p2' });
});
