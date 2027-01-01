import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const [garcia, norte] = [{ id: '30000000-0000-4000-8000-000000000001', name: 'Casa García', status: 'active' }, { id: '30000000-0000-4000-8000-000000000002', name: 'Bodega Norte', status: 'active' }];
const worker = (last: number, name: string) => ({ employee_id: `20000000-0000-4000-8000-00000000000${last}`, name, category: 'Ayudante', pays_overtime: false, status: 'active' });
const crew = [worker(1, 'José Martínez'), worker(2, 'Tomás Vega')];
const attended = (last: number, day_fraction: string, is_holiday = false) => ({ ...crew[last - 1], id: `a${last}`, version: 1, project_id: garcia.id, work_date: '2026-01-28', day_fraction, overtime_hours: '0', entry_time: null, exit_time: null, budget_category_id: null, is_paid: false, is_holiday });
const closed = { id: 'c0000000-0000-4000-8000-000000000001', version: 2, project_id: garcia.id, type: 'daily', log_date: '2026-01-28', weather: 'sunny', workers_present: 1, status: 'closed', entries: [] };

async function open(page: Page, projects: { id: string }[], more: [string, { id: string }][] = []) {
  const phone = { isOffline: false };
  const records = [...projects.map((one) => ['project', one]), ['crew', { id: garcia.id, employees: crew }], ...more] as [string, { id: string }][];
  await page.clock.setFixedTime(new Date('2026-01-28T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'resident', project_ids: projects.map(({ id }) => id), limits: {} } } }));
  await page.route('**/api/dashboard', (route) => (phone.isOffline ? route.abort() : route.fulfill({ json: { user_id: 'luis', organization_id: 'a', generated_at: '2026-01-28T17:32:00Z', today: '2026-01-28', attention: { count: 1, items: [{ kind: 'correction', severity: 'warning', id: 'g1', project_id: garcia.id, project_name: garcia.name, title: 'Cemento', amount_cents: 1_200_00, date: '2026-01-27' }] } } })));
  await page.route('**/api/sync/pull**', (route) => (phone.isOffline ? route.abort() : route.fulfill({ json: { changes: records.map(([type, record]) => ({ type, id: record.id, operation: 'upsert', record })), next_cursor: 'c1', has_more: false, project_ids: projects.map(({ id }) => id), is_first: true } })));
  await page.route('**/api/sync/push', (route) => route.abort());
  await page.goto('/inicio');
  return phone;
}

test('the resident starts with who works today and what is left to do', async ({ page }) => {
  await open(page, [garcia], [['attendance', attended(1, '1')], ['attendance', attended(2, '0')], ['daily_log', closed]]);
  const day = page.getByRole('region', { name: 'Hoy en Casa García' });
  await expect(day.getByText('1 de 2 en obra')).toBeVisible();
  await expect(day.getByText('1 falta: Tomás Vega')).toBeVisible();
  await expect(day.getByText('Hecha')).toHaveCount(2);
  await expect(day.getByRole('link', { name: /Bitácora de hoy/ })).toHaveAttribute('href', `/bitacoras/${closed.id}`);
  await expect(page.getByRole('link', { name: /Gasto por corregir/ })).toHaveAttribute('href', '/finanzas/g1');
  await expect(page.getByText('Aún no registras gastos.')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
});

test('a list that is not finished says who is left, not that nobody is missing', async ({ page }) => {
  await open(page, [garcia], [['attendance', attended(1, '1')]]);
  const day = page.getByRole('region', { name: 'Hoy en Casa García' });
  await expect(day.getByText('1 de 2 en obra')).toBeVisible();
  await expect(day.getByText('1 sin registrar')).toBeVisible();
  await expect(day.getByText('Nadie falta')).toHaveCount(0);
});

test('with two projects each one leads to its own list, and what was taken without a signal counts', async ({ page }) => {
  const phone = await open(page, [garcia, norte]);
  await expect(page.getByRole('region', { name: 'Hoy en Bodega Norte' }).getByText('Sin personal asignado')).toBeVisible();
  const day = page.getByRole('region', { name: 'Hoy en Casa García' });
  await expect(day.getByText('Falta pasar lista')).toBeVisible();
  phone.isOffline = true;
  await day.getByRole('link', { name: 'Pasar lista', exact: true }).click();
  await expect(page.getByLabel('Obra', { exact: true })).toHaveValue(garcia.id);
  await page.getByRole('button', { name: 'Todos completos' }).click();
  await page.getByRole('button', { name: 'Guardar lista' }).filter({ visible: true }).click();
  await expect(page.getByText('Guardada en este dispositivo')).toBeVisible();
  await page.goto('/inicio');
  await expect(day.getByText('2 de 2 en obra')).toBeVisible();
  await expect(day.getByText('Guardada, falta subirla')).toBeVisible();
});

test('a delivery that is expected leads to its receiving screen', async ({ page }) => {
  const order = (last: number, more: object) => ({ id: `70000000-0000-4000-8000-00000000000${last}`, folio: `PED-2026-004${last}`, status: 'approved', project_id: garcia.id, required_date: '2026-01-30', items: [{ id: `i${last}`, quantity: '10', received_quantity: '0' }], ...more });
  await open(page, [garcia], [order(5, {}), order(6, { status: 'received' }), order(7, { project_id: norte.id })].map((one) => ['purchase_order', one]));
  const link = page.getByRole('region', { name: 'Hoy en Casa García' }).getByRole('link', { name: /Entrega por recibir/ });
  await expect(link).toHaveCount(1);
  await expect(link).toContainText('PED-2026-0045 · 30 ene 2026');
  await expect(link).toHaveAttribute('href', '/pedidos/recibir?id=70000000-0000-4000-8000-000000000005');
});

test('who rests because of a holiday is not left to be marked', async ({ page }) => {
  await open(page, [garcia], [['attendance', attended(1, '1')], ['attendance', attended(2, '0', true)]]);
  const day = page.getByRole('region', { name: 'Hoy en Casa García' });
  await expect(day.getByText('1 de 2 en obra')).toBeVisible();
  await expect(day.getByText('1 de festivo', { exact: true })).toBeVisible();
  for (const text of [/sin registrar/, /falta:/]) await expect(day.getByText(text)).toHaveCount(0);
});
