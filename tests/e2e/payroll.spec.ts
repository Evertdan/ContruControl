import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const garcia = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García' };
const period = { id: 'a0000000-0000-4000-8000-000000000001', version: 1, project_id: garcia.id, project_name: garcia.name, starts_on: '2026-01-13', ends_on: '2026-01-27', status: 'draft' };
const pay = (more = {}) => ({ full_days: 12, half_days: 1, overtime_hours: '6', gross_cents: 5_300_00, deductions_cents: 0, net_cents: 5_300_00, pending_advances_cents: 0, ...more });
const slip = (last: number, name: string, more = {}) => ({ id: null as string | null, employee_id: `20000000-0000-4000-8000-00000000000${last}`, name, category: 'Albañil', missing_days: [] as string[], pay: pay() as ReturnType<typeof pay> | null, signed_at: null as string | null, paid_at: null as string | null, ...more });
const jose = slip(1, 'José Martínez');
const miguel = slip(2, 'Miguel Torres', { pay: pay({ full_days: 10, half_days: 3, overtime_hours: '0', gross_cents: 4_025_00, deductions_cents: 500_00, net_cents: 3_525_00 }) });
const pedro = slip(3, 'Pedro Sánchez', { pay: null, missing_days: ['2026-01-24'] });
const totalOf = (employees: ReturnType<typeof slip>[]) => employees.reduce((all, one) => all + (one.pay?.net_cents ?? 0), 0);
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);
const seen = (page: Page, text: string) => page.getByText(text, { exact: true }).filter({ visible: true });

async function open(page: Page, employees: ReturnType<typeof slip>[], path = `/${period.id}`, role = 'accountant') {
  const server = { payroll: { ...period, employees, net_cents: totalOf(employees) }, sent: [] as { method: string; path: string; body: Record<string, unknown> }[] };
  await page.clock.setFixedTime(new Date('2026-01-28T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [garcia], next_cursor: null } }));
  await page.route('**/api/payroll-periods?*', (route) => {
    const status = new URL(route.request().url()).searchParams.get('status');
    return route.fulfill({ json: { data: [{ ...period, people: null, net_cents: null }, { ...period, id: 'b', project_name: null, status: 'paid', people: 2, net_cents: 9_325_00 }].filter((one) => !status || one.status === status), next_cursor: null } });
  });
  await page.route(/\/api\/payroll-periods(\/[^?]*)?$/, (route) => {
    const [method, { pathname }] = [route.request().method(), new URL(route.request().url())];
    if (method !== 'GET') server.sent.push({ method, path: pathname, body: route.request().postDataJSON() });
    return route.fulfill({ status: method === 'POST' ? 201 : 200, json: server.payroll });
  });
  await page.goto(`/personal/nomina${path}`);
  return server;
}

test('the periods are listed by state, and a new one takes the usual dates', async ({ page }) => {
  const server = await open(page, [jose], '');
  await expect(seen(page, 'Todas las obras')).toBeVisible();
  await expect(seen(page, '$9,325.00')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Por cerrar' }).click();
  await expect(seen(page, '$9,325.00')).toHaveCount(0);
  await page.getByRole('button', { name: 'Nueva prenómina' }).filter({ visible: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Elegir periodo' });
  await sheet.getByRole('button', { name: 'Quincena pasada' }).click();
  await expect(sheet.getByLabel('Desde')).toHaveValue('2026-01-01');
  await expect(sheet.getByLabel('Hasta')).toHaveValue('2026-01-15');
  await sheet.getByLabel('Obra').selectOption(garcia.name);
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Calcular' }).click();
  await expect(page).toHaveURL(new RegExp(`/personal/nomina/${period.id}$`));
  expect(server.sent[0]!.body).toMatchObject({ starts_on: '2026-01-01', ends_on: '2026-01-15', project_id: garcia.id });
});

test('a draft shows what each person is paid and which lists are missing', async ({ page }) => {
  const server = await open(page, [jose, miguel, pedro]);
  await expect(page.getByText('2 de 3 personas con todos sus días')).toBeVisible();
  await expect(page.getByText('A 1 persona le falta asistencia.')).toBeVisible();
  for (const text of ['$5,300.00', '$3,525.00', '$500.00', 'Sin calcular', 'Falta la lista del 24 ene 2026']) await expect(seen(page, text).first()).toBeVisible();
  await expect(page.getByText('No sustituye el recibo fiscal CFDI de nómina.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Cambiar periodo' }).click();
  await page.getByRole('dialog').getByLabel('Hasta').fill('2026-01-25');
  await page.getByRole('dialog').getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(server.sent[0]).toMatchObject({ method: 'PATCH', body: { version: 1, starts_on: '2026-01-13', ends_on: '2026-01-25', project_id: garcia.id } });
});

test('the manager reads it without changing it', async ({ page }) => {
  await open(page, [jose], undefined, 'manager');
  await expect(page.getByRole('cell', { name: /José Martínez/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cambiar periodo' })).toHaveCount(0);
});
