import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const [garcia, central] = ['c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002'];
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, status = 'available', role = 'manager', agreed: object = {}) {
  const server = { sent: [] as { path: string; body: Record<string, unknown> }[], problem: undefined as object | undefined };
  const tool = { id: 't1', version: 3, code: 'HER-0012', name: 'Revolvedora', serial_number: null, value_cents: 15_000_00, status, location_id: status === 'rented' ? null : central, location: status === 'rented' ? null : 'Bodega central', location_kind: 'warehouse', responsible_employee_id: null, responsible: null, since: '2026-01-10', rental: status === 'rented' ? { id: 'r1', renter_name: 'Obras del Norte', starts_on: '2026-01-05', expected_return_on: '2026-01-30', is_late: false, ...agreed } : null, photos: [], history: [] };
  await page.clock.setFixedTime(new Date('2026-01-27T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route('**/api/inventory/locations?*', (route) => route.fulfill({ json: { data: [{ id: central, name: 'Bodega central', kind: 'warehouse', project_id: null }, { id: garcia, name: 'Casa García', kind: 'project', project_id: 'p1' }], next_cursor: null } }));
  await page.route('**/api/employees?*', (route) => route.fulfill({ json: { data: [{ id: 'e1', name: 'Luis Hernández' }], next_cursor: null } }));
  await page.route(/\/api\/assets\/t1/, (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: tool });
    server.sent.push({ path: new URL(request.url()).pathname.replace('/api/assets/t1/', ''), body: request.postDataJSON() });
    if (server.problem) return route.fulfill({ status: 409, json: { error: server.problem } });
    tool.version += 1;
    return route.fulfill({ status: 201, json: tool });
  });
  await page.goto('/inventario/herramienta/t1');
  return server;
}
const act = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

test('a piece goes to another place with somebody, and says if another moved it first', async ({ page }) => {
  const server = await open(page);
  server.problem = { code: 'VERSION_CONFLICT', message: 'Alguien cambió esta herramienta.' };
  await act(page, 'Trasladar');
  const sheet = page.getByRole('dialog', { name: 'Trasladar' });
  await sheet.getByLabel('A', { exact: true }).selectOption('Casa García');
  await sheet.getByLabel('Responsable').selectOption('Luis Hernández');
  await sheet.getByLabel(/Va en camino/).check();
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Registrar' }).click();
  await expect(sheet.getByText('Alguien cambió esta herramienta.')).toBeVisible();
  server.problem = undefined;
  await sheet.getByRole('button', { name: 'Registrar' }).click();
  await expect(sheet).toHaveCount(0);
  expect(server.sent[1]).toEqual({ path: 'events', body: { id: server.sent[0]!.body.id, version: 3, type: 'transfer', to_location_id: garcia, responsible_employee_id: 'e1', in_transit: true, notes: '' } });
});

test('it is rented with what was agreed, which is what will be collected', async ({ page }) => {
  const server = await open(page);
  await act(page, 'Rentar a un tercero');
  const sheet = page.getByRole('dialog', { name: 'Rentar Revolvedora' });
  await sheet.getByRole('button', { name: 'Registrar renta' }).click();
  await expect(sheet.getByText('Escribe cuánto te pagará en total.')).toBeVisible();
  await sheet.getByLabel('Rentada a').fill('Obras del Norte');
  await sheet.getByLabel('Precio por semana').fill('2,000');
  await sheet.getByLabel('Regresa').fill('2026-02-10');
  await sheet.getByLabel('Total acordado').fill('4000');
  await sheet.getByLabel('Lleva factura').check();
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Registrar renta' }).click();
  await expect(sheet).toHaveCount(0);
  expect(server.sent).toEqual([{ path: 'rentals', body: { id: expect.any(String), version: 3, renter_name: 'Obras del Norte', rate_period: 'week', rate_cents: 2_000_00, starts_on: '2026-01-27', expected_return_on: '2026-02-10', due_date: '2026-01-27', total_cents: 4_000_00, has_invoice: true } }]);
});

test('the total is proposed with whole periods, and its calculation is seen before saving', async ({ page }) => {
  const server = await open(page);
  await act(page, 'Rentar a un tercero');
  const sheet = page.getByRole('dialog', { name: 'Rentar Revolvedora' });
  await sheet.getByLabel('Rentada a').fill('Obras del Norte');
  await sheet.getByLabel('Precio por semana').fill('500');
  await expect(sheet.getByText('×')).toHaveCount(0);
  await sheet.getByLabel('Regresa').fill('2026-02-06');
  await expect(sheet.getByText('2 semanas × $500 = $1,000', { exact: true })).toBeVisible();
  await sheet.getByText('Día', { exact: true }).click();
  await expect(sheet.getByText('10 días × $500 = $5,000', { exact: true })).toBeVisible();
  await expect(sheet.getByLabel('Total acordado')).toHaveValue('5,000');
  await sheet.getByText('Semana', { exact: true }).click();
  await expect(sheet.getByLabel('Total acordado')).toHaveValue('1,000');
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Registrar renta' }).click();
  await expect(sheet).toHaveCount(0);
  expect(server.sent[0]!.body).toMatchObject({ rate_cents: 500_00, expected_return_on: '2026-02-06', total_cents: 1_000_00 });
});

test('a total that the person wrote stays when the days change', async ({ page }) => {
  const server = await open(page);
  await act(page, 'Rentar a un tercero');
  const sheet = page.getByRole('dialog', { name: 'Rentar Revolvedora' });
  await sheet.getByLabel('Precio por semana').fill('500');
  await sheet.getByLabel('Regresa').fill('2026-02-06');
  await sheet.getByLabel('Total acordado').fill('900');
  await sheet.getByLabel('Regresa').fill('2026-02-20');
  await expect(sheet.getByText('4 semanas × $500 = $2,000', { exact: true })).toBeVisible();
  await expect(sheet.getByLabel('Total acordado')).toHaveValue('900');
  await sheet.getByRole('button', { name: 'Registrar renta' }).click();
  await expect(sheet).toHaveCount(0);
  expect(server.sent[0]!.body).toMatchObject({ expected_return_on: '2026-02-20', total_cents: 900_00 });
});

test('a rented one comes back, and may need to be repaired', async ({ page }) => {
  const server = await open(page, 'rented');
  await expect(page.getByRole('button', { name: 'Trasladar', exact: true })).toHaveCount(0);
  await act(page, 'Registrar devolución');
  const sheet = page.getByRole('dialog', { name: 'Registrar devolución' });
  await sheet.getByLabel('Queda en').selectOption('Bodega central');
  await sheet.getByLabel(/Regresó dañada/).check();
  await sheet.getByRole('button', { name: 'Registrar' }).click();
  await expect(sheet).toHaveCount(0);
  expect(server.sent).toEqual([{ path: 'return', body: { id: expect.any(String), version: 3, to_location_id: central, returned_on: '2026-01-27', needs_repair: true, notes: '' } }]);
});

test('one that comes back late proposes what its extra time costs, and the person decides', async ({ page }) => {
  const agreed = { expected_return_on: '2026-01-19', is_late: true, rate_period: 'week', rate_cents: 500_00 };
  const back = async (more = {}) => { const server = await open(page, 'rented', 'manager', { ...agreed, ...more }); await act(page, 'Registrar devolución'); return { server, sheet: page.getByRole('dialog', { name: 'Registrar devolución' }) }; };
  const { server, sheet } = await back();
  const extra = sheet.getByLabel('Cobro extra (opcional)');
  await expect(sheet.getByText('2 semanas × $500 = $1,000', { exact: true })).toBeVisible();
  await expect(extra).toHaveValue('1,000');
  await sheet.getByLabel('Regresó el').fill('2026-01-26');
  await expect(sheet.getByText('1 semana × $500 = $500', { exact: true })).toBeVisible();
  await expect(extra).toHaveValue('500');
  expect(await violations(page)).toEqual([]);
  await sheet.getByLabel('Regresó el').fill('2026-01-19');
  await expect(extra).toHaveCount(0);
  await sheet.getByLabel('Regresó el').fill('2026-01-26');
  await sheet.getByLabel('Queda en').selectOption('Bodega central');
  await sheet.getByRole('button', { name: 'Registrar' }).click();
  await expect(sheet).toHaveCount(0);
  expect(server.sent[0]!.body).toMatchObject({ returned_on: '2026-01-26', extra_cents: 500_00 });
  const second = await back();
  await second.sheet.getByLabel('Cobro extra (opcional)').fill('');
  await second.sheet.getByRole('button', { name: 'Registrar' }).click();
  await expect(second.sheet).toHaveCount(0);
  expect(second.server.sent[0]!.body).not.toHaveProperty('extra_cents');
  // What was forgiven is not proposed again, but it can be charged.
  await expect((await back({ is_cancelled: true })).sheet.getByLabel('Cobro extra (opcional)')).toHaveValue('');
});

test('it is retired with its reason, only by who manages the inventory', async ({ page }) => {
  const server = await open(page);
  await act(page, 'Dar de baja');
  const sheet = page.getByRole('dialog', { name: 'Dar de baja' });
  await sheet.getByLabel('Robo o extravío').check();
  await sheet.getByLabel('Qué pasó').fill('No apareció al cerrar la obra');
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Dar de baja' }).click();
  await expect(sheet).toHaveCount(0);
  expect(server.sent[0]!.body).toMatchObject({ type: 'retire', retire_reason: 'theft', notes: 'No apareció al cerrar la obra' });
  await open(page, 'available', 'resident');
  await expect(page.getByRole('button', { name: 'Mandar a reparar' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dar de baja' })).toHaveCount(0);
});

const top = async (page: Page, label: string) => (await page.getByRole('dialog').getByLabel(label, { exact: true }).boundingBox())!.y;

test('renting shows the periods in a row and both days side by side', async ({ page }) => {
  await open(page);
  await act(page, 'Rentar a un tercero');
  await expect(async () => expect(await top(page, 'Sale')).toBe(await top(page, 'Regresa'))).toPass({ timeout: 20_000 });
  const dialog = (await page.getByRole('dialog').boundingBox())!;
  const back = (await page.getByRole('dialog').getByLabel('Regresa').boundingBox())!;
  expect(back.x + back.width).toBeLessThan(dialog.x + dialog.width);
  const periods = page.getByRole('dialog').locator('.cc-choice');
  const rows = await periods.evaluateAll((all) => all.map((one) => one.getBoundingClientRect().y));
  expect(new Set(rows).size).toBe(1);
});

test('the reasons to retire are boxes, two in a row', async ({ page }) => {
  await open(page);
  await act(page, 'Dar de baja');
  const sheet = page.getByRole('dialog', { name: 'Dar de baja' });
  expect((await sheet.getByRole('radio').first().boundingBox())!.width).toBeLessThanOrEqual(1);
  await sheet.getByText('Venta', { exact: true }).click();
  await expect(sheet.getByLabel('Venta')).toBeChecked();
});
