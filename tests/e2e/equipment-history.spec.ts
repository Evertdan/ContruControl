import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const digger = {
  id: 'q1', version: 4, archived_at: null, name: 'Retroexcavadora', kind: 'machinery', ownership: 'owned', status: 'active', meter_unit: 'hours', meter_value: '2990', next_maintenance_meter: '3000', monthly_hours: '160', maintenance_interval: '500', fuel_liters_per_hour: '7',
  operator_employee_id: null, operator: null, project_id: 'p1', project: 'Casa García', failures: [],
};
const line = { occurred_on: '2026-01-17', until_on: null, author: 'Luis Hernández', project: 'Casa García', hours: null, liters: null, meter_value: null, description: null, resolution: null, photo_count: 0, cost_cents: 0, expense: null };
const lines = [
  { ...line, id: 'l1', type: 'fuel', liters: '200', cost_cents: 5_600_00, expense: { id: 't1', folio: 'GAS-2026-0008', status: 'pending' } },
  { ...line, id: 'l2', type: 'usage', hours: '8', meter_value: '2508', photo_count: 1, cost_cents: 2_000_00 },
  { ...line, id: 'l3', type: 'failure', description: 'Fuga de aceite', resolution: 'Cambio de manguera' },
  { ...line, id: 'l4', type: 'assignment', project: null },
  { ...line, id: 'l5', type: 'assignment', project: null, is_elsewhere: true },
];

async function open(page: Page, role = 'manager', machine = digger) {
  const asked: string[] = [];
  const seesCosts = role !== 'resident';
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route(/\/api\/equipment/, (route) => {
    const { pathname, search } = new URL(route.request().url());
    if (!pathname.endsWith('/events')) return route.fulfill({ json: machine });
    asked.push(search);
    const data = search.includes('type=') ? [] : seesCosts ? lines : lines.map(({ cost_cents: _, expense: _expense, ...one }) => one);
    return route.fulfill({ json: { data, next_cursor: null, ...(seesCosts && { spent_this_month_cents: 9_100_00 }) } });
  });
  await page.goto('/equipos/q1');
  return asked;
}

test('the history brings together its work, fuel, failures and places, with what each one cost', async ({ page }) => {
  const asked = await open(page);
  const history = page.getByRole('region', { name: 'Historial' });
  await expect(page.getByText('$9,100.00').filter({ visible: true })).toBeVisible();
  for (const text of ['200 L · Casa García', '8 h · Casa García', 'Fuga de aceite · Reparada: Cambio de manguera', 'Sin obra', 'Otra obra']) await expect(history.getByText(text).filter({ visible: true })).toBeVisible();
  await expect(history.getByRole('link', { name: 'GAS-2026-0008, por aprobar' })).toHaveAttribute('href', '/finanzas/t1');
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await history.getByLabel('Mostrar').selectOption('Servicio');
  await expect.poll(() => asked.at(-1)).toBe('?type=maintenance');
  await expect(history.getByText('Aquí aparece lo que registres de este equipo.')).toBeVisible();
});

test('a resident sees what happened, without what it cost', async ({ page }) => {
  await open(page, 'resident');
  const history = page.getByRole('region', { name: 'Historial' });
  await expect(history.getByText('200 L · Casa García').filter({ visible: true })).toBeVisible();
  await expect(history.getByText('$')).toHaveCount(0);
});

test('a phone reads the history as a list, with each cost at the right', async ({ page, isMobile }) => {
  await open(page);
  const history = page.getByRole('region', { name: 'Historial' });
  await expect(history.getByRole('table')).toBeVisible({ visible: !isMobile });
  await expect(history.getByRole('list').getByRole('listitem')).toHaveCount(isMobile ? 5 : 0);
  // The link of its expense is long, and does not squeeze what happened.
  if (isMobile) expect((await history.getByText('200 L · Casa García').filter({ visible: true }).boundingBox())!.width).toBeGreaterThan(120);
});

test('a manager uses the machines of their projects, and only looks at the others', async ({ page }) => {
  await open(page);
  const use = page.getByRole('link', { name: /^(Uso|Registrar uso|Diésel|Reportar falla)$/ }).filter({ visible: true });
  await expect(use.first()).toBeVisible();
  await open(page, 'manager', { ...digger, project_id: 'p2', project: 'Nave Sur' });
  await expect(page.getByText('Nave Sur').filter({ visible: true }).first()).toBeVisible();
  await expect(use).toHaveCount(0);
});
