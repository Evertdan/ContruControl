import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const jose = { id: '20000000-0000-4000-8000-000000000001', name: 'José Martínez', kind: 'site', category: 'Oficial albañil', daily_wage_cents: 400_00, work_hours: '8', lunch_hours: '1', pays_overtime: true, overtime_rate_cents: 50_00, phone: null, status: 'active', terminated_on: null, version: 1, projects: [] };
const advance = (last: number, more = {}) => ({ id: `90000000-0000-4000-8000-00000000000${last}`, version: 1, amount_cents: 500_00, recovered_cents: 0, given_on: '2026-01-20', payment_method: 'cash', notes: null, cancelled_at: null, cancel_reason: null, ...more });
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, role: string) {
  const server = { advances: [advance(1), advance(2, { recovered_cents: 200_00 }), advance(3, { recovered_cents: 500_00 })] as ReturnType<typeof advance>[], sent: [] as Record<string, unknown>[], isLost: false };
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route(`**/api/employees/${jose.id}`, (route) => route.fulfill({ json: jose }));
  await page.route('**/payslips?*', (route) => route.fulfill({ json: { data: [], next_cursor: null } }));
  await page.route('**/api/salary-advances?*', (route) => route.fulfill({ json: { data: server.advances, next_cursor: null, earned_cents: 5_300_00, pending_cents: server.advances.reduce((all, one) => all + (one.cancelled_at ? 0 : one.amount_cents - one.recovered_cents), 0) } }));
  await page.route('**/api/salary-advances', (route) => {
    const body = route.request().postDataJSON();
    server.sent.push(body);
    if (server.isLost) { server.isLost = false; return route.abort(); }
    server.advances.unshift(advance(4, { ...body }));
    return route.fulfill({ status: 201, json: {} });
  });
  await page.route('**/api/salary-advances/*/cancel', (route) => {
    const body = route.request().postDataJSON();
    if (!body.reason) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa la cancelación.', fields: { reason: 'Escribe el motivo, de al menos 3 letras.' } } } });
    server.sent.push(body);
    Object.assign(server.advances.find(({ id }) => route.request().url().includes(id))!, { cancelled_at: '2026-01-27T18:00:00Z', cancel_reason: body.reason });
    return route.fulfill({ json: {} });
  });
  await page.goto(`/personal/${jose.id}`);
  return server;
}

test('an advance is given once and changes what is owed', async ({ page }) => {
  const server = await open(page, 'accountant');
  const section = page.getByRole('region', { name: 'Adelantos' });
  for (const text of ['Por descontar', 'Falta descontar $300.00', 'Descontado']) await expect(section.getByText(text, { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Por pagar' }).getByText('$4,500.00')).toBeVisible();
  await page.getByRole('button', { name: 'Registrar adelanto' }).click();
  const sheet = page.getByRole('dialog', { name: 'Registrar adelanto' });
  await expect(sheet.getByText('Lleva ganado $5,300.00 en días sin pagar.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Registrar' }).click();
  await expect(sheet.getByText('Escribe cuánto le diste.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await sheet.getByLabel('Importe').fill('1,000');
  await sheet.getByLabel('Transferencia').check();
  server.isLost = true;
  await sheet.getByRole('button', { name: 'Registrar' }).click();
  await expect(sheet.getByRole('alert')).toBeVisible();
  await sheet.getByRole('button', { name: 'Registrar' }).click();
  await expect(sheet).toHaveCount(0);
  expect(server.sent[1]).toEqual(server.sent[0]);
  expect(server.sent[1]).toMatchObject({ employee_id: jose.id, amount_cents: 1_000_00, payment_method: 'transfer', notes: null });
  await expect(page.getByRole('region', { name: 'Por pagar' }).getByText('$3,500.00')).toBeVisible();
});

test('from 2027 it says before saving how much is a loan and how much can be given', async ({ page }) => {
  const server = await open(page, 'accountant');
  server.advances = [advance(1, { amount_cents: 1_000_00, loan_cents: 1_000_00 })];
  const asked: (string | null)[] = [];
  await page.route('**/api/salary-advances?*', (route) => {
    const day = new URL(route.request().url()).searchParams.get('given_on');
    asked.push(day);
    const room = day === '2026-12-30' ? {} : { on_account_room_cents: 1_680_00, loan_room_cents: 13_400_00 };
    return route.fulfill({ json: { data: server.advances, next_cursor: null, earned_cents: 3_360_00, pending_cents: 1_000_00, loan_cents: 1_000_00, deduct_cents: 164_64, ...(day && room) } });
  });
  await page.reload();
  const owed = page.getByRole('region', { name: 'Por pagar' });
  await expect(owed.getByText('$3,195.36')).toBeVisible();
  await expect(owed).toContainText('Le quedan $835.36 de préstamo para los siguientes pagos.');
  await expect(page.getByRole('region', { name: 'Adelantos' })).toContainText('Préstamo $1,000.00');
  await page.getByRole('button', { name: 'Registrar adelanto' }).click();
  const sheet = page.getByRole('dialog', { name: 'Registrar adelanto' });
  await expect(sheet.getByText('Hasta $15,080.00: $1,680.00 a cuenta de lo ganado y $13,400.00 de préstamo.')).toBeVisible();
  await sheet.getByLabel('Importe').fill('1,500');
  await expect(sheet).toContainText('A cuenta de lo ganado$1,500.00Préstamo$0.00');
  await expect(sheet).toContainText('Se descuenta de su próxima prenómina.');
  await sheet.getByLabel('Importe').fill('2,000');
  await expect(sheet).toContainText('A cuenta de lo ganado$1,680.00Préstamo$320.00');
  await expect(sheet).toContainText('Del préstamo, cada pago descuenta hasta 30 % de lo que gane arriba del mínimo.');
  expect(await violations(page)).toEqual([]);
  // One of before is not split.
  await sheet.getByLabel('Fecha').fill('2026-12-30');
  await expect(sheet.getByText(/^Hasta /)).toHaveCount(0);
  await expect(sheet.getByText('Préstamo')).toHaveCount(0);
  expect(asked).toContain('2026-12-30');
  await sheet.getByLabel('Importe').fill('20,000');
  await page.route('**/api/salary-advances', (route) => route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos del adelanto.', fields: { amount_cents: 'Sus préstamos no pueden pasar de un mes de sueldo. Puedes darle hasta $15,080.00.' } } } }));
  await sheet.getByRole('button', { name: 'Registrar' }).click();
  await expect(sheet.getByText('Sus préstamos no pueden pasar de un mes de sueldo. Puedes darle hasta $15,080.00.')).toBeVisible();
});

test('only one that no pay returned is cancelled, with its reason', async ({ page }) => {
  await open(page, 'admin');
  await expect(page.getByRole('button', { name: /^Cancelar el adelanto/ })).toHaveCount(1);
  await page.getByRole('button', { name: 'Cancelar el adelanto de $500.00 del 20 ene 2026' }).click();
  const sheet = page.getByRole('dialog', { name: 'Cancelar adelanto' });
  await sheet.getByRole('button', { name: 'Cancelar adelanto' }).click();
  await expect(sheet.getByText('Escribe el motivo, de al menos 3 letras.')).toBeVisible();
  await sheet.getByLabel('Motivo').fill('Se capturó dos veces');
  await sheet.getByRole('button', { name: 'Cancelar adelanto' }).click();
  await expect(page.getByText('Cancelado', { exact: true })).toBeVisible();
  await expect(page.getByText(/Se capturó dos veces/)).toBeVisible();
});

test('the manager sees the advances without giving any', async ({ page }) => {
  await open(page, 'manager');
  await expect(page.getByRole('region', { name: 'Adelantos' }).getByText('Por descontar')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Registrar adelanto' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Cancelar el adelanto/ })).toHaveCount(0);
});
