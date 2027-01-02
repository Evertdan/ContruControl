import { expect, type Page, test } from '@playwright/test';
import type * as Queue from '@/lib/offline/queue';
import type * as Store from '@/lib/offline/store';
import { legible as violations } from './legible';
import { loadOffline } from './offline';

declare const offline: typeof Queue & typeof Store;

const garcia = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García', status: 'active' };
const company = { id: 'a', tax_rate: '0.16', auto_approve_limit_cents: 2_000_00, manager_approve_limit_cents: 20_000_00 };
const refused = { status: 'rejected', error: { code: 'INVALID_TRANSITION', message: 'La obra está suspendida. Elige otra obra.' } };

/** A phone with one expense captured without a signal. */
async function open(page: Page) {
  const phone = { isOffline: false, sent: 0, last: {} as object, answer: { status: 'applied' } as object };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'resident', project_ids: [garcia.id], limits: company } } }));
  await page.route('**/api/sync/pull**', (route) => (phone.isOffline ? route.abort() : route.fulfill({ json: { changes: [['company', company], ['project', garcia]].map(([type, record]) => ({ type, id: (record as { id: string }).id, operation: 'upsert', record })), next_cursor: 'c1', has_more: false, project_ids: [garcia.id], is_first: true } })));
  await page.route('**/api/sync/push', (route) => {
    if (phone.isOffline) return route.abort();
    const { operations } = route.request().postDataJSON() as { operations: { id: string; payload: { id: string } }[] };
    phone.sent += operations.length;
    phone.last = operations.at(-1)!.payload;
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
  // A phone that is not on screen does not try again by itself: only the button sends.
  await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' }));
  return phone;
}

test('what waits in the phone is seen, goes up and the screen says so', async ({ page }) => {
  const phone = await open(page);
  await expect(page.getByRole('heading', { name: 'Esperan señal' })).toBeVisible();
  await expect(page.getByText('Gasto · $1,250.00')).toBeVisible();
  await expect(page.getByText(/^Grava y arena · Casa García · hoy \d\d:\d\d · Folio pendiente$/)).toBeVisible();
  await expect(page.getByText(/^Última sincronización: hoy/).filter({ visible: true })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  phone.isOffline = false;
  await page.getByRole('button', { name: 'Subir ahora' }).click();
  await expect(page.getByText('Todo está al día')).toBeVisible();
  await expect(page.getByText(/^Subimos 1 registro a las \d\d:\d\d\.$/)).toBeVisible();
  expect(phone.sent).toBe(1);
  expect(await violations(page)).toEqual([]);
  await page.reload();
  await expect(page.getByText('No tienes registros por subir.')).toBeVisible();
});

test('losing the signal with a screen open is said over it, until it comes back', async ({ page, context }) => {
  await open(page);
  const band = page.getByRole('status').filter({ hasText: 'Sin conexión. Tus capturas se guardan aquí.' });
  await expect(band).toHaveCount(0);
  await context.setOffline(true);
  await expect(band).toBeVisible();
  expect((await band.boundingBox())!.y).toBeLessThan((await page.getByRole('banner').boundingBox())!.y);
  expect(await violations(page)).toEqual([]);
  await context.setOffline(false);
  await expect(band).toHaveCount(0);
});

test('opening without an answer and then uploading takes the notice away', async ({ page }) => {
  const phone = await open(page);
  const band = page.getByRole('status').filter({ hasText: 'Sin conexión. Tus capturas se guardan aquí.' });
  // Until this page has failed, leaving it would cancel its upload and look like the failure of the next one.
  await expect(page.getByRole('heading', { name: 'Esperan señal' })).toBeVisible();
  let isCut = true;
  // The device never loses its network: it is the server that does not answer.
  await page.route('**/api/me', (route) => (isCut ? route.abort() : route.fallback()));
  // Opening tries to upload by itself: until that fails, it could still take the place of the button.
  const failed = page.waitForEvent('requestfailed', (request) => request.url().endsWith('/api/sync/push'));
  await page.reload();
  await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' }));
  await expect(band).toBeVisible();
  await failed;
  isCut = false;
  phone.isOffline = false;
  await page.getByRole('button', { name: 'Subir ahora' }).click();
  await expect(page.getByText('Todo está al día')).toBeVisible();
  await expect(band).toHaveCount(0);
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

test('a refused expense is corrected without a signal, or discarded', async ({ page }) => {
  const phone = await open(page);
  Object.assign(phone, { isOffline: false, answer: refused });
  await page.getByRole('button', { name: 'Subir ahora' }).click();
  await page.getByRole('link', { name: 'Corregir: Gasto · $1,250.00' }).click();
  await expect(page.getByText('La obra está suspendida. Elige otra obra.')).toBeVisible();
  await expect(page.getByLabel('¿Cuánto pagaste?')).toHaveValue('1,250.00');
  expect(await violations(page)).toEqual([]);
  const press = (name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true }).click();
  phone.isOffline = true;
  await page.getByLabel('Descripción').fill('x');
  await press('Volver a enviar');
  await expect(page.getByText('Escribe al menos 3 letras.')).toBeVisible();
  await page.getByLabel('Descripción').fill('Grava, 7 m³');
  await press('Volver a enviar');
  await expect(page.getByRole('heading', { name: 'Esperan señal' })).toBeVisible();
  await expect(page.getByText(/^Grava, 7 m³ · Casa García/)).toBeVisible();
  phone.isOffline = false;
  await press('Subir ahora');
  await expect.poll(() => phone.last).toMatchObject({ description: 'Grava, 7 m³', total_cents: 1_250_00 });
  await page.getByRole('link', { name: 'Corregir: Gasto · $1,250.00' }).click();
  await press('Descartar');
  await expect(page.getByRole('dialog')).toContainText('Este gasto solo existe en este dispositivo.');
  await page.getByRole('dialog').getByRole('button', { name: 'Descartar', exact: true }).click();
  await expect(page.getByText('No tienes registros por subir.')).toBeVisible();
});

test('one that is too big says what can be done with it, and what is lost when nothing can', async ({ page }) => {
  const phone = await open(page);
  await loadOffline(page);
  await page.evaluate(async (project_id) => {
    const store = await offline.LocalStore.open({ userId: 'luis', organizationId: 'a' });
    const log = { project_id, log_date: '2026-01-26' };
    for (const [type, payload] of Object.entries({
      'transaction.create': { total_cents: 900_00, project_id }, 'purchase_order.upsert': { items: [] }, 'daily_log.upsert': { ...log, type: 'daily' }, 'attendance.upsert': { project_id, date: '2026-01-26', entries: [] },
    })) await offline.capture(store, type, { id: crypto.randomUUID(), ...payload, bulk: 'ñ'.repeat(2_700_000) });
    store.close();
  }, garcia.id);
  phone.isOffline = false;
  await page.goto('/pendientes');
  const card = (title: string) => page.getByRole('listitem').filter({ hasText: title });
  await expect(card('Gasto · $900.00')).toContainText('Este gasto es demasiado grande para subirlo. Toca «Corregir gasto» y acorta la descripción.');
  await expect(card('Gasto · $900.00').getByRole('link')).toHaveText('Corregir gasto');
  await expect(card('Pedido')).toContainText('Este pedido es demasiado grande para subirlo. Toca «Revisar pedido» y quita materiales o acorta las notas.');
  await expect(card('Pedido').getByRole('link')).toHaveText('Revisar pedido');
  await expect(card('Bitácora del')).toContainText('Esta bitácora es demasiado grande para subirla. Para acortarla, entra a Bitácoras, toca «Escribir la de hoy» y elige su obra y su fecha.');
  await expect(card('Lista del')).toContainText('Esta captura es demasiado grande para subirla y aquí no se puede corregir. Si la descartas, se pierde lo que capturaste.');
  await expect(page.getByText('Divídela en varias')).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
});

test('closing the session with something to upload asks first, and then erases it', async ({ page }) => {
  const phone = await open(page);
  let closed = 0;
  await page.route('**/api/auth/sign-out', (route) => { closed += 1; return route.fulfill({ json: { next: 'sign-in' } }); });
  const bases = () => page.evaluate(async () => (await indexedDB.databases()).map(({ name }) => name).filter((name) => name?.includes('luis')));
  await page.goto('/ajustes');
  const leave = () => page.getByRole('button', { name: 'Cerrar sesión' }).filter({ visible: true }).first().click();
  await leave();
  const dialog = page.getByRole('dialog', { name: 'Cerrar sesión' });
  await expect(dialog).toContainText('Tienes 1 registro sin guardar en el servidor. Si sales ahora, se borra de este dispositivo.');
  expect(await violations(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialog).toHaveCount(0);
  expect([closed, (await bases()).length]).toEqual([0, 1]);
  await leave();
  await dialog.getByRole('link', { name: 'Ver pendientes' }).click();
  await expect(page.getByText('Gasto · $1,250.00')).toBeVisible();
  await page.goto('/ajustes');
  await leave();
  await dialog.getByRole('button', { name: 'Salir y borrar' }).click();
  await page.waitForURL('**/entrar');
  expect([closed, await bases(), phone.sent]).toEqual([1, [], 0]);
});

test('closing the session always ends at the sign-in, also in the middle of a download', async ({ page }) => {
  const phone = await open(page);
  phone.isOffline = false;
  await page.goto('/ajustes');
  await expect.poll(() => phone.sent).toBe(1);
  // From here each download waits until the app is on its way to the sign-in, which also takes its time.
  let release = () => {};
  const leaving = new Promise<void>((resolve) => { release = resolve; });
  let asked = 0;
  await page.route('**/api/sync/pull**', async (route) => { asked += 1; await leaving; await route.fulfill({ json: { changes: [], next_cursor: '2', has_more: false } }).catch(() => {}); });
  await page.route('**/api/auth/sign-out', (route) => route.fulfill({ json: { next: 'sign-in' } }));
  await page.route('**/entrar', async (route) => { release(); await new Promise((resolve) => setTimeout(resolve, 1000)); await route.continue().catch(() => {}); });
  await page.reload();
  await expect.poll(() => asked).toBeGreaterThan(0);
  const visited: string[] = [];
  page.on('request', (request) => { if (request.isNavigationRequest()) visited.push(new URL(request.url()).pathname); });
  await page.getByRole('button', { name: 'Cerrar sesión' }).filter({ visible: true }).first().click();
  await page.waitForURL('**/entrar');
  expect([...new Set(visited)]).toEqual(['/entrar']); // the button and the sync may both ask for it
});

test('the menu says how many are missing and opens each module of the role', async ({ page, isMobile }) => {
  await open(page);
  await page.goto('/menu');
  const status = page.getByRole('banner').getByRole('link', { name: 'Sin conexión' });
  await expect(status).toBeVisible({ visible: !isMobile });
  await expect(page.getByText('Constructora de Prueba · Residente').filter({ visible: true })).toBeVisible();
  const modules = page.getByRole('main');
  await expect(modules.getByRole('link', { name: /Obras/ })).toHaveAttribute('href', '/proyectos');
  await expect(modules.getByRole('link', { name: /Clientes|Equipo de trabajo/ })).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  await expect(modules.getByRole('button', { name: /Instalar la app/ })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => {} })));
  await modules.getByRole('button', { name: /Instalar la app/ }).click();
  await page.getByRole('dialog', { name: 'Instala ContruControl' }).getByRole('button', { name: 'Ahora no' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await modules.getByRole('link', { name: /Pendientes de subir/ }).filter({ hasText: '1 registro' }).click();
  await expect(page.getByText('Gasto · $1,250.00')).toBeVisible();
});

test('with more than 80 % of the space used, it says so before a capture is lost', async ({ page }) => {
  const use = (usage: number) => page.addInitScript((used) => { Object.defineProperty(navigator.storage, 'estimate', { configurable: true, value: () => Promise.resolve({ usage: used, quota: 100 }) }); }, usage);
  await use(80);
  await open(page);
  await expect(page.getByText('Gasto · $1,250.00')).toBeVisible();
  await expect(page.getByText(/Queda poco espacio/)).toHaveCount(0);
  await use(81);
  await page.reload();
  await expect(page.getByText(/Queda poco espacio en este dispositivo/)).toBeVisible();
  expect(await violations(page)).toEqual([]);
});
