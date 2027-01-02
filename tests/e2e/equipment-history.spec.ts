import { expect, type Page, test } from '@playwright/test';
import { legible } from './legible';

const digger = {
  id: 'q1', version: 4, archived_at: null, name: 'Retroexcavadora', kind: 'machinery', ownership: 'owned', status: 'active', meter_unit: 'hours', meter_value: '2990', next_maintenance_meter: '3000', monthly_hours: '160', maintenance_interval: '500', fuel_liters_per_hour: '7',
  operator_employee_id: null, operator: null, project_id: 'p1', project: 'Casa García', failures: [],
};
const line = { occurred_on: '2026-01-17', until_on: null, author: 'Luis Hernández', project: 'Casa García', hours: null, liters: null, meter_value: null, description: null, resolution: null, photo_count: 0, cost_cents: 0, expense: null, voided_at: null as string | null, voider: null as string | null, void_reason: null as string | null, is_last_use: false };
const lines = [
  { ...line, id: 'l1', type: 'fuel', liters: '200', cost_cents: 5_600_00, expense: { id: 't1', folio: 'GAS-2026-0008', status: 'pending' } },
  { ...line, id: 'l2', type: 'usage', hours: '8', meter_value: '2508', photo_count: 1, cost_cents: 2_000_00, is_last_use: true },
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
  expect(await legible(page)).toEqual([]);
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

const voidButton = (page: Page) => page.getByRole('button', { name: 'Anular el uso del 17 ene 2026' }).filter({ visible: true });

test('an admin voids the last use with a reason, and it stays marked in the history', async ({ page }) => {
  await open(page, 'admin');
  const last = lines[1]!;
  const sent: object[] = [];
  let isVoided = false;
  await page.route(/\/api\/equipment\/q1(\/events)?(\?.*)?$/, (route) => {
    if (!isVoided) return route.fallback();
    if (!route.request().url().includes('/events')) return route.fulfill({ json: { ...digger, version: 5, meter_value: '2500' } });
    const voided = { ...last, cost_cents: 0, is_last_use: false, voided_at: '2026-01-18T16:00:00Z', voider: 'Ana', void_reason: 'Se escribió mal el contador' };
    return route.fulfill({ json: { data: [voided, lines[0]], next_cursor: null, spent_this_month_cents: 0 } });
  });
  await page.route('**/api/equipment/q1/events/l2/void', (route) => {
    sent.push(route.request().postDataJSON());
    if (sent.length === 1) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa la anulación.', fields: { reason: 'Escribe el motivo, de al menos 3 letras.' } } } });
    isVoided = true;
    return route.fulfill({ json: digger });
  });
  await voidButton(page).click();
  const sheet = page.getByRole('dialog', { name: 'Anular uso' });
  await expect(sheet).toContainText('Se quitan $2,000.00 de los gastos de Casa García, y el contador vuelve a la lectura anterior. El registro queda en el historial con tu nombre y el motivo.');
  await expect(sheet).toContainText('El combustible no se anula: es un gasto aparte y se cancela en Finanzas.');
  expect(await legible(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Anular uso' }).click();
  await expect(sheet.getByText('Escribe el motivo, de al menos 3 letras.')).toBeVisible();
  await sheet.getByLabel('Motivo').fill('Se escribió mal el contador');
  await sheet.getByRole('button', { name: 'Anular uso' }).click();
  await expect(sheet).toHaveCount(0);
  expect(sent).toEqual([{ reason: '' }, { reason: 'Se escribió mal el contador' }]);
  const history = page.getByRole('region', { name: 'Historial' });
  await expect(history.getByText('Anulado', { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(history.getByText(/^Ana · 18 ene 2026 \d\d:\d\d · Se escribió mal el contador$/).filter({ visible: true })).toBeVisible();
  await expect(voidButton(page)).toHaveCount(0);
  // The new data take the place of the old ones.
  await expect(page.getByRole('region', { name: 'Resumen', includeHidden: true })).toHaveCount(1);
  await expect(page.getByText('2,500 h', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  expect(await legible(page)).toEqual([]);
});

test('when it can no longer be voided it says why, and only an admin is offered it', async ({ page }) => {
  await open(page, 'admin');
  const why = 'Después se registró un servicio con ese contador. Este uso ya no se puede anular.';
  await page.route('**/api/equipment/q1/events/l2/void', (route) => route.fulfill({ status: 409, json: { error: { code: 'INVALID_TRANSITION', message: why } } }));
  await voidButton(page).click();
  const sheet = page.getByRole('dialog', { name: 'Anular uso' });
  await sheet.getByLabel('Motivo').fill('Se escribió mal');
  await sheet.getByRole('button', { name: 'Anular uso' }).click();
  await expect(sheet.getByText(why)).toBeVisible();
  await sheet.getByRole('button', { name: 'Ver los datos actuales' }).click();
  await expect(sheet).toHaveCount(0);
  await open(page, 'manager');
  await expect(page.getByText('8 h · Casa García').filter({ visible: true })).toBeVisible();
  await expect(voidButton(page)).toHaveCount(0);
});

test('a place that another one replaced says so with words', async ({ page }) => {
  await open(page);
  const history = page.getByRole('region', { name: 'Historial' });
  await expect(history.getByText('Otra obra').filter({ visible: true })).toBeVisible();
  await expect(history.getByText('Sustituida')).toHaveCount(0);
  await page.route(/\/api\/equipment\/q1\/events/, (route) => route.fulfill({ json: { data: [{ ...lines[3], is_superseded: true }, lines[4]], next_cursor: null } }));
  await page.reload();
  await expect(history.getByText('Sustituida', { exact: true }).filter({ visible: true })).toHaveCount(1);
  await expect(history.getByText('Después se registró otra asignación desde un día anterior.').filter({ visible: true })).toBeVisible();
  expect(await legible(page)).toEqual([]);
});
