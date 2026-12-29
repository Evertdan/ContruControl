import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const garcia = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García', status: 'active' };
const company = { id: 'a', tax_rate: '0.16', auto_approve_limit_cents: 2_000_00, manager_approve_limit_cents: 20_000_00 };
const refused = { status: 'rejected', error: { code: 'INVALID_TRANSITION', message: 'La obra está suspendida. Elige otra obra.' } };

/** A phone with one expense captured without a signal. */
async function open(page: Page) {
  const phone = { isOffline: false, sent: 0, answer: { status: 'applied' } as object };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'resident', project_ids: [garcia.id], limits: company } } }));
  await page.route('**/api/sync/pull**', (route) => (phone.isOffline ? route.abort() : route.fulfill({ json: { changes: [['company', company], ['project', garcia]].map(([type, record]) => ({ type, id: (record as { id: string }).id, operation: 'upsert', record })), next_cursor: 'c1', has_more: false, project_ids: [garcia.id], is_first: true } })));
  await page.route('**/api/sync/push', (route) => {
    if (phone.isOffline) return route.abort();
    const { operations } = route.request().postDataJSON() as { operations: { id: string; payload: { id: string } }[] };
    phone.sent += operations.length;
    return route.fulfill({ json: { results: operations.map(({ id, payload }) => ({ id, record: { id: payload.id, version: 1 }, ...phone.answer })) } });
  });
  await page.goto('/finanzas/gasto');
  await expect(page.getByLabel('¿Cuánto pagaste?')).toBeVisible();
  phone.isOffline = true;
  await page.getByLabel('¿Cuánto pagaste?').fill('1250');
  await page.getByRole('radio', { name: 'Materiales' }).check();
  await page.getByLabel('Descripción').fill('Grava y arena');
  await page.getByRole('button', { name: 'Guardar gasto' }).filter({ visible: true }).click();
  await expect(page.getByText('Guardado en este dispositivo')).toBeVisible();
  await page.goto('/pendientes');
  return phone;
}
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

test('what waits in the phone is seen, goes up and the screen says so', async ({ page }) => {
  const phone = await open(page);
  await expect(page.getByRole('heading', { name: 'Esperan señal' })).toBeVisible();
  await expect(page.getByText('Gasto · $1,250.00')).toBeVisible();
  await expect(page.getByText(/^Grava y arena · Casa García · hoy \d\d:\d\d$/)).toBeVisible();
  await expect(page.getByText(/^Última sincronización: hoy/).filter({ visible: true })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  phone.isOffline = false;
  await page.getByRole('button', { name: 'Subir ahora' }).click();
  await expect(page.getByText('Todo está al día')).toBeVisible();
  await expect(page.getByText('Subimos 1 registro.')).toBeVisible();
  expect(phone.sent).toBe(1);
  expect(await violations(page)).toEqual([]);
  await page.reload();
  await expect(page.getByText('No tienes registros por subir.')).toBeVisible();
});

test('what the server refused says why, is sent again or is discarded after asking', async ({ page }) => {
  const phone = await open(page);
  Object.assign(phone, { isOffline: false, answer: refused });
  await page.getByRole('button', { name: 'Subir ahora' }).click();
  await expect(page.getByRole('heading', { name: 'Necesitan tu revisión' })).toBeVisible();
  await expect(page.getByText('La obra está suspendida. Elige otra obra.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Intentar de nuevo: Gasto · $1,250.00' }).click();
  await expect.poll(() => phone.sent).toBe(2);
  await page.getByRole('button', { name: 'Descartar: Gasto · $1,250.00' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Si lo descartas, no se puede recuperar.');
  expect(await violations(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'Volver' }).click();
  await expect(page.getByText('Gasto · $1,250.00')).toBeVisible();
  await page.getByRole('button', { name: 'Descartar: Gasto · $1,250.00' }).click();
  await dialog.getByRole('button', { name: 'Descartar', exact: true }).click();
  // It did not arrive anywhere, so it does not count as uploaded.
  await expect(page.getByText('No tienes registros por subir.')).toBeVisible();
});
