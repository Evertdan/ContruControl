import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const address = '**/api/account/export';
const copy = { id: '7b1f7c52-0d0c-4c57-8f0e-2f3f0a4f1a11', requested_at: '2026-01-10T18:00:00Z', status: 'ready', parts: [{ name: 'Datos.zip', url: '/descarga/0' }, { name: 'Archivos 1.zip', url: '/descarga/1' }] };
async function open(page: Page, found: object, role = 'admin', path = '/ajustes/cuenta') {
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route(address, (route) => route.fulfill({ json: found }));
  await page.route('**/api/account/close', (route) => route.fulfill({ json: { closes_at: null, erases_at: null, can_cancel: true, must_ask_again: false, is_erasing: false, has_started: false } }));
  await page.goto(path);
}
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

test('an Admin arrives from the index, asks for a copy and follows it until it is ready', async ({ page }) => {
  await open(page, { copy: null, left_today: 3 }, 'admin', '/ajustes');
  await page.getByRole('link', { name: /Datos y cierre/ }).filter({ visible: true }).click();
  await expect(page).toHaveURL('/ajustes/cuenta');
  await expect(page.getByText('Todavía no has pedido ninguna copia.')).toBeVisible();
  await expect(page.getByText('Puedes pedir hasta 3 copias al día.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  let found: object = { copy: { ...copy, status: 'pending', parts: [] }, left_today: 2 };
  await page.route(address, (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 202, json: { status: 'pending' } }) : route.fulfill({ json: found })));
  const sent = page.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith('/account/export'));
  await page.getByRole('button', { name: 'Pedir una copia' }).click();
  expect((await sent).postDataJSON()).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/) });
  await expect(page.getByText('En preparación')).toBeVisible();
  await expect(page.getByRole('button', { name: /copia/ })).toHaveCount(0);
  found = { copy, left_today: 2 };
  await expect(page.getByText('Lista', { exact: true })).toBeVisible({ timeout: 10_000 }); // by itself
  expect(await violations(page)).toEqual([]);
});

test('a file is downloaded with an address asked for at that moment', async ({ page }) => {
  await open(page, { copy, left_today: 2 });
  await expect(page.getByRole('button', { name: /Archivos 1\.zip/ })).toBeVisible();
  await page.route(address, (route) => route.fulfill({ json: { copy: { ...copy, parts: copy.parts.map((one) => ({ ...one, url: `${one.url}?nueva` })) }, left_today: 2 } }));
  await page.route('**/descarga/**', (route) => route.fulfill({ body: 'zip', headers: { 'content-disposition': 'attachment; filename="Archivos 1.zip"' } }));
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: /Archivos 1\.zip/ }).click();
  expect((await saved).url()).toContain('/descarga/1?nueva');
  await expect(page.getByText('Copia de tus datos')).toBeVisible();
});

test('the limit of the day, a copy that failed and one that is gone say what to do', async ({ page }) => {
  await open(page, { copy, left_today: 0 });
  await expect(page.getByText('Ya pediste 3 copias en un día. Mañana puedes pedir otra.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pedir otra copia' })).toHaveCount(0);
  await open(page, { copy: { ...copy, status: 'expired', parts: [] }, left_today: 3 });
  await expect(page.getByText('Ya no está disponible')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pedir otra copia' })).toBeVisible();
  await open(page, { copy: { ...copy, status: 'failed', parts: [] }, left_today: 3 });
  await expect(page.getByText('Este intento no cuenta para el límite del día.')).toBeVisible();
  const sent = page.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith('/account/export'));
  await page.getByRole('button', { name: 'Intentar de nuevo' }).click();
  expect((await sent).postDataJSON()).not.toEqual({ id: copy.id });
});

test('without a signal it can be tried again, and a refusal is told', async ({ page }) => {
  await open(page, { copy: null, left_today: 1 });
  await expect(page.getByRole('button', { name: 'Pedir una copia' })).toBeVisible();
  await page.route(address, (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 429, json: { error: { code: 'RATE_LIMITED', message: 'Pediste 3 copias en un día. Mañana puedes pedir otra.' } } }) : route.abort()));
  await page.getByRole('button', { name: 'Pedir una copia' }).click();
  await expect(page.getByText('Pediste 3 copias en un día. Mañana puedes pedir otra.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Conéctate a internet e intenta de nuevo.')).toBeVisible();
  await page.route(address, (route) => route.fulfill({ json: { copy: null, left_today: 1 } }));
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByText('Todavía no has pedido ninguna copia.')).toBeVisible();
});

test('only an Admin finds it', async ({ page }) => {
  await open(page, { copy, left_today: 3 }, 'manager', '/ajustes');
  await expect(page.getByRole('link', { name: /Empresa y documentos/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Datos y cierre/ })).toHaveCount(0);
  await page.goto('/ajustes/cuenta');
  await expect(page.getByText('No tienes acceso a esta sección')).toBeVisible();
});
