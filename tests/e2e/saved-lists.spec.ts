import { expect, type Page, test } from '@playwright/test';

const project = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García', status: 'active' };
const line = { id: '90000000-0000-4000-8000-000000000001', product_name: 'Cemento gris', unit: 'bultos', quantity: '50', received_quantity: '0' };
const order = { id: '80000000-0000-4000-8000-000000000001', folio: 'PED-2026-0045', status: 'approved', project_id: project.id, required_date: null, items: [line] };
const log = { id: '60000000-0000-4000-8000-000000000001', project_id: project.id, type: 'daily', log_date: '2026-01-26', weather: 'rainy', workers_present: 6, status: 'closed', version: 1, entries: [] };
const crew = { id: project.id, employees: [{ employee_id: '20000000-0000-4000-8000-000000000001', name: 'José Martínez', category: 'Ayudante', pays_overtime: false }] };
const expense = { id: '50000000-0000-4000-8000-000000000001', type: 'expense', created_by: 'luis', description: 'Clavos', category: 'materials', occurred_on: '2026-01-27', total_cents: 250_00, project_id: project.id, status: 'pending', required_approver: 'manager', decision_reason: null };
const records = [['project', project], ['crew', crew], ['daily_log', log], ['purchase_order', order], ['expense', expense]] as const;

/** A resident with the work downloaded at 18:00. Without a signal, nothing that asks the server answers. */
async function open(page: Page, path: string) {
  const phone = { isOffline: false };
  const serve = (url: string, json: object) => page.route(url, (route) => (phone.isOffline ? route.abort() : route.fulfill({ json })));
  await page.clock.setFixedTime(new Date('2026-01-28T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'resident', project_ids: [project.id], limits: {} } } }));
  await serve('**/api/sync/pull**', { changes: records.map(([type, record]) => ({ type, id: record.id, operation: 'upsert', record })), next_cursor: 'c1', has_more: false, project_ids: [project.id], is_first: true });
  await serve('**/api/dashboard', { user_id: 'luis', organization_id: 'a', generated_at: '2026-01-28T18:00:00Z', today: '2026-01-28', attention: { count: 0, items: [] } });
  await serve('**/api/daily-logs?*', { data: [], next_cursor: null, is_today_missing: false });
  await page.goto(path);
  return phone;
}

const screens: [string, string, (page: Page) => ReturnType<Page['getByText']>][] = [
  ['the day of the resident', '/inicio', (page) => page.getByRole('heading', { name: 'Hoy en Casa García' })],
  ['the list of attendance', `/personal/lista?obra=${project.id}`, (page) => page.getByRole('group', { name: 'José Martínez' })],
  ['the delivery of an order', `/pedidos/recibir?id=${order.id}`, (page) => page.getByRole('region', { name: 'Cemento gris' })],
  ['the own expenses', '/finanzas', (page) => page.getByRole('link', { name: 'Clavos' })],
  ['the daily logs', '/bitacoras', (page) => page.getByText('Esta obra aún no tiene bitácoras')],
];

for (const [name, path, content] of screens) {
  test(`without a signal, ${name} says when its data was brought`, async ({ page }) => {
    const phone = await open(page, path);
    await expect(content(page)).toBeVisible();
    await expect(page.getByText(/^Actualizado/)).toHaveCount(0);
    phone.isOffline = true;
    // Later the same day: the time is the one of the data, not the one of now.
    await page.clock.setFixedTime(new Date('2026-01-28T20:30:00Z'));
    await page.reload();
    await expect(page.getByText(/^Actualizado hoy \d\d:00$/)).toBeVisible();
  });
}
