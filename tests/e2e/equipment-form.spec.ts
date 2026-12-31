import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const digger = {
  id: 'q1', version: 4, archived_at: null as string | null, name: 'Retroexcavadora CAT 320', kind: 'machinery', ownership: 'owned', status: 'active', meter_unit: 'hours', meter_value: '2500', next_maintenance_meter: '3000', monthly_hours: '160', maintenance_interval: '500', fuel_liters_per_hour: '7',
  operator_employee_id: 'e1', operator: 'Luis Hernández', project_id: 'p1', project: 'Casa García', failures: [], monthly_cost_cents: 40_000_00, fuel_price_cents: 25_00, hourly_cost: { base_cents: 250_00, operator_cents: 62_50, fuel_cents: 175_00, total_cents: 487_50 },
};
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, path: string, role = 'manager') {
  const server = { sent: [] as { method: string; path: string; body: Record<string, unknown> }[], one: { ...digger } };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route('**/api/employees?*', (route) => route.fulfill({ json: { data: [{ id: 'e1', name: 'Luis Hernández', daily_wage_cents: 500_00, work_hours: '8' }], next_cursor: null } }));
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [{ id: 'p1', name: 'Casa García' }], next_cursor: null } }));
  await page.route(/\/api\/equipment/, (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: request.url().includes('/events') ? { data: [], next_cursor: null } : server.one });
    const path = new URL(request.url()).pathname;
    server.sent.push({ method: request.method(), path, body: request.postDataJSON() });
    if (path.endsWith('/archive')) server.one.archived_at = '2026-01-20T00:00:00Z';
    return route.fulfill({ status: 201, json: server.one });
  });
  await page.goto(path);
  return server;
}

test('a machine is added, and its cost of an hour is calculated while it is written', async ({ page }) => {
  const server = await open(page, '/equipos/nuevo');
  await expect(page.getByText('Sin datos')).toBeVisible();
  await page.getByLabel('Nombre').fill('Retroexcavadora');
  await page.getByLabel('Contador actual').fill('2,500');
  await page.getByLabel('Servicio cada, horas').fill('500');
  await page.getByLabel('Costo al mes').fill('40,000');
  // More decimals than what is kept: it is not calculated, and the screen goes on.
  await page.getByLabel('Horas al mes').fill('0.1234567');
  await expect(page.getByText('Sin datos')).toBeVisible();
  await page.getByLabel('Horas al mes').fill('160');
  await page.getByLabel('Litros por hora').fill('7,0');
  await page.getByLabel('Precio por litro').fill('25');
  await page.getByLabel('Operador').selectOption('e1');
  await page.getByLabel('Está en').selectOption('Casa García');
  await expect(page.getByText('$487.50')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Guardar equipo' }).click();
  await expect(page).toHaveURL(/\/equipos\/[0-9a-f-]{36}$/);
  expect(server.sent[0]!.body).toEqual({
    id: expect.any(String), name: 'Retroexcavadora', kind: 'machinery', ownership: 'owned', meter_unit: 'hours', meter_value: '2500', maintenance_interval: '500', monthly_cost_cents: 40_000_00, monthly_hours: '160',
    fuel_liters_per_hour: '7.0', fuel_price_cents: 25_00, operator_employee_id: 'e1', project_id: 'p1',
  });
});

test('one in kilometers is a vehicle, and what is not known is sent as zero', async ({ page }) => {
  const server = await open(page, '/equipos/nuevo');
  await page.getByLabel('Se mide en').selectOption('Kilómetros');
  await expect(page.getByLabel('Tipo')).toHaveValue('vehicle');
  await page.getByLabel('Nombre').fill('Camioneta');
  await page.getByLabel('Servicio cada, km').fill('5000');
  await page.getByLabel('Contador actual').fill('85000');
  await page.getByRole('button', { name: 'Guardar equipo' }).click();
  await expect.poll(() => server.sent[0]?.body).toMatchObject({ kind: 'vehicle', meter_unit: 'km', monthly_cost_cents: 0, monthly_hours: '0', fuel_liters_per_hour: '0', fuel_price_cents: 0, operator_employee_id: null, project_id: null });
});

test('it is edited without its meter or its place, and archived after asking', async ({ page }) => {
  const server = await open(page, '/equipos/q1/editar');
  await expect(page.getByLabel('Costo al mes')).toHaveValue('40000.00');
  await expect(page.getByLabel('Contador actual')).toHaveCount(0);
  await page.getByLabel('Horas al mes').fill('200');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page).toHaveURL(/\/equipos\/q1$/);
  expect(server.sent[0]).toMatchObject({ method: 'PATCH', body: { version: 4, monthly_hours: '200' } });
  expect(server.sent[0]!.body).not.toHaveProperty('meter_value');
  await page.getByRole('button', { name: 'Archivar' }).click();
  await page.getByRole('dialog', { name: 'Archivar equipo' }).getByRole('button', { name: 'Archivar' }).click();
  await expect(page.getByRole('button', { name: 'Restaurar' })).toBeVisible();
  expect(server.sent[1]!.path).toBe('/api/equipment/q1/archive');
});

test('a resident does not manage it', async ({ page }) => {
  await open(page, '/equipos/q1', 'resident');
  await expect(page.getByText('2,500 h', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Editar' })).toHaveCount(0);
});

test('the fields are in pairs, as designed, and the operator says what a day of theirs costs', async ({ page }) => {
  await open(page, '/equipos/nuevo');
  const top = async (label: string) => (await page.getByLabel(label).boundingBox())!.y;
  for (const [left, right] of [['Se mide en', 'Contador actual'], ['Costo al mes', 'Horas al mes'], ['Litros por hora', 'Precio por litro']] as const) await expect(async () => expect(await top(left)).toBe(await top(right))).toPass({ timeout: 20_000 });
  await expect(page.getByLabel('Operador').getByRole('option')).toHaveText(['Sin operador', 'Luis Hernández · $500.00 al día']);
});
