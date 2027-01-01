import { expect, type Page, test } from '@playwright/test';
import { legible } from './legible';

const truck = {
  id: 'q2', version: 1, archived_at: null, name: 'Camioneta Ford F-150', kind: 'vehicle', ownership: 'owned', status: 'failure', meter_unit: 'km', meter_value: '85000', next_maintenance_meter: '90000', monthly_hours: '0', maintenance_interval: '5000', fuel_liters_per_hour: '0',
  operator_employee_id: null, operator: null, project_id: null, project: null, failures: [{ id: 'f1', failure_type: 'mechanical', severity: 'critical', description: 'Pierde agua del radiador', reported_at: '2026-01-26T23:20:00Z', reported_by: 'Luis Hernández', photos: [] }],
};

async function open(page: Page, path: string, role = 'manager') {
  const server = { sent: [] as Record<string, unknown>[], isRepaired: false };
  await page.clock.setFixedTime(new Date('2026-01-27T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route(/\/api\/equipment/, (route) => {
    if (route.request().method() === 'GET' && route.request().url().includes('/events')) return route.fulfill({ json: { data: [], next_cursor: null } });
    if (route.request().method() === 'GET') return route.fulfill({ json: { ...truck, ...(server.isRepaired && { failures: [], status: 'active' }) } });
    const body = route.request().postDataJSON();
    server.sent.push(body);
    if (!body.resolution) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos de la reparación.', fields: { resolution: 'Escribe qué se reparó, en al menos 3 letras.' } } } });
    return route.fulfill({ json: { ...truck, expense: body.total_cents > 0 ? { id: 't1', folio: 'GAS-2026-0009', status: 'pending' } : null } });
  });
  await page.goto(path);
  return server;
}

async function repairing(page: Page) {
  const server = await open(page, '/equipos/q2/falla/f1');
  await page.getByRole('button', { name: 'Marcar reparada' }).click();
  return server;
}

test('a repair with a cost leaves one expense, and says that it waits to be approved', async ({ page }) => {
  const server = await open(page, '/equipos/q2');
  await page.getByRole('button', { name: 'Marcar reparada' }).click();
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Escribe qué se reparó, en al menos 3 letras.')).toBeVisible();
  await page.getByLabel('Qué se reparó').fill('Cambio de manguera');
  await page.getByLabel('Contador').fill('85010,5');
  await expect(page.getByLabel('Forma de pago')).toHaveCount(0);
  await page.getByLabel('Costo con IVA').fill('1,200');
  await page.getByLabel('Forma de pago').selectOption('Transferencia');
  expect(await legible(page)).toEqual([]);
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Su costo quedó como el gasto GAS-2026-0009, que espera aprobación.')).toBeVisible();
  expect(server.sent[1]).toEqual({ resolution: 'Cambio de manguera', total_cents: 1_200_00, meter_value: '85010.5', payment_method: 'transfer', has_invoice: false, occurred_on: '2026-01-27' });
});

test('a meter with grouped thousands is the same number', async ({ page }) => {
  const server = await repairing(page);
  await page.getByLabel('Qué se reparó').fill('Cambio de manguera');
  await page.getByLabel('Contador').fill('85,010');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect.poll(() => server.sent[0]).toMatchObject({ meter_value: '85010' });
});

test('one without a cost registers no expense', async ({ page }) => {
  const server = await repairing(page);
  await page.getByLabel('Qué se reparó').fill('Se apretó la abrazadera');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('La ficha del equipo ya se actualizó.')).toBeVisible();
  expect(server.sent[0]).toEqual({ resolution: 'Se apretó la abrazadera', total_cents: 0, meter_value: '' });
});

test('one that is already repaired says so, and a resident does not repair', async ({ page }) => {
  await open(page, '/equipos/q2/falla/f9');
  await expect(page.getByText('Esta falla ya no está pendiente')).toBeVisible();
  await open(page, '/equipos/q2', 'resident');
  await expect(page.getByText('Pierde agua del radiador')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Marcar reparada' })).toHaveCount(0);
});

test('a failure has its own page, and it is repaired from the bottom of a phone', async ({ page, isMobile }) => {
  await open(page, '/equipos/q2/falla/f1');
  await expect(page.getByText('Sin resolver')).toBeVisible();
  for (const said of ['Mecánica', 'No', 'Pierde agua del radiador']) await expect(page.getByText(said, { exact: true })).toBeVisible();
  for (const name of ['Tipo', 'Puede usarse', 'Reportada']) await expect(page.getByRole('term').filter({ hasText: name })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Qué pasó' })).toBeVisible();
  await expect(page.getByLabel('Qué se reparó')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Acción principal' }).getByRole('button', { name: 'Marcar reparada' })).toHaveCount(isMobile ? 1 : 0);
  await expect(page.getByRole('button', { name: 'Marcar reparada' })).toHaveCount(1);
  expect(await legible(page)).toEqual([]);
});

test('a resident sees the failure, but does not repair it', async ({ page }) => {
  await open(page, '/equipos/q2/falla/f1', 'resident');
  await expect(page.getByText('Pierde agua del radiador')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Marcar reparada' })).toHaveCount(0);
});

test('cost and meter go together in a panel, which only a desktop cancels', async ({ page, isMobile }) => {
  await repairing(page);
  const panel = page.getByRole('dialog', { name: 'Marcar reparada' });
  const [cost, meter] = [(await panel.getByLabel('Costo con IVA').boundingBox())!, (await panel.getByLabel('Contador').boundingBox())!];
  expect(Math.abs(cost.y - meter.y)).toBeLessThan(2);
  expect(cost.x).toBeLessThan(meter.x);
  await expect(panel.getByRole('button', { name: 'Cancelar' })).toHaveCount(isMobile ? 0 : 1);
  await panel.getByRole('button', { name: isMobile ? 'Cerrar' : 'Cancelar' }).click();
  await expect(panel).toHaveCount(0);
});

test('a machine says what is wrong, leads to the failure and is repaired over its own page', async ({ page, isMobile }) => {
  const server = await open(page, '/equipos/q2', 'admin'); // who may both report and repair
  await expect(page.getByText('Pierde agua del radiador. No se puede usar.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver la falla' })).toHaveAttribute('href', '/equipos/q2/falla/f1');
  await expect(page.getByRole('region', { name: 'Acción principal' }).getByRole('button', { name: 'Marcar reparada' })).toHaveCount(isMobile ? 1 : 0);
  await expect(page.getByRole('link', { name: /^Reportar (otra )?falla$/ })).toHaveCount(1);
  await page.getByRole('button', { name: 'Marcar reparada' }).click();
  await page.getByLabel('Qué se reparó').fill('Se apretó la abrazadera');
  server.isRepaired = true;
  await page.getByRole('button', { name: 'Guardar' }).click();
  await page.getByRole('link', { name: 'Volver al equipo' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Pierde agua del radiador')).toHaveCount(0);
  await expect(page).toHaveURL(/\/equipos\/q2$/);
});

test('when the project where it failed is stopped, and only then, the cost goes to another one', async ({ page }) => {
  await repairing(page);
  const sent: Record<string, unknown>[] = [];
  const refusals = [{ code: 'INVALID_TRANSITION', message: 'Esta falla ya se marcó como reparada.' }, { code: 'INVALID_TRANSITION', message: 'Esta obra está detenida.', fields: { project_id: 'Elige otra obra.' } }];
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [{ id: 'p2', name: 'Remodelación López' }], next_cursor: null } }));
  await page.route('**/failures/f1/resolve', (route) => {
    const error = refusals[sent.push(route.request().postDataJSON()) - 1];
    return error ? route.fulfill({ status: 409, json: { error } }) : route.fallback();
  });
  const other = page.getByLabel('Cargar el costo a otra obra');
  const save = page.getByRole('button', { name: 'Guardar' });
  await page.getByLabel('Qué se reparó').fill('Cambio de manguera');
  await page.getByLabel('Costo con IVA').fill('1200');
  await save.click();
  // Somebody else repaired it: another project would not help.
  await expect(page.getByRole('button', { name: 'Ver los datos actuales' })).toBeVisible();
  await expect(other).toHaveCount(0);
  await save.click();
  await expect(other).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ver los datos actuales' })).toHaveCount(0);
  await expect(page.getByText('El costo se registra como gasto de la obra donde falló')).toHaveCount(0);
  expect(await legible(page)).toEqual([]);
  await save.click();
  await expect(page.getByText('Elige otra obra.', { exact: true })).toBeVisible();
  expect(sent).toHaveLength(2);
  await other.selectOption('Remodelación López');
  await save.click();
  await expect(page.getByText('Su costo quedó como el gasto GAS-2026-0009, que espera aprobación.')).toBeVisible();
  expect(sent[1]).not.toHaveProperty('project_id');
  expect(sent[2]).toEqual({ ...sent[1], project_id: 'p2' });
});
