import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const garcia = 'c0000000-0000-4000-8000-000000000001';
const mixer = { id: 't1', version: 3, code: 'HER-0012', name: 'Revolvedora 1 saco', serial_number: 'RV-88', value_cents: 15_000_00, status: 'in_use', location_id: garcia, location: 'Casa García', location_kind: 'project', responsible_employee_id: 'e1', responsible: 'Luis Hernández', since: '2026-01-10', rental: null };
const drill = { ...mixer, id: 't2', code: 'HER-0013', name: 'Rotomartillo', status: 'rented', location_id: null, location: null, responsible: null, rental: { id: 'r1', renter_name: 'Obras del Norte', starts_on: '2026-01-05', expected_return_on: '2026-01-12', is_late: true, receivable_id: 'a1', total_cents: 4_000_00, pending_cents: 1_500_00 } };
const history = [{ id: 'h2', type: 'transferred', notes: 'Se llevó con sus cables', retire_reason: null, at: '2026-01-10T16:00:00.000Z', author: 'Ana', from: 'Bodega central', to: 'Casa García', responsible: 'Luis Hernández' }, { id: 'h1', type: 'created', notes: null, retire_reason: null, at: '2026-01-02T16:00:00.000Z', author: 'Ana', from: null, to: 'Bodega central', responsible: null }];
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, path: string, role = 'manager') {
  const server = { asked: [] as string[], sent: [] as { method: string; path: string; body: Record<string, unknown> }[] };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route('**/api/inventory/locations?*', (route) => route.fulfill({ json: { data: [{ id: garcia, name: 'Casa García', kind: 'project', project_id: 'p1' }], next_cursor: null } }));
  await page.route('**/api/employees?*', (route) => route.fulfill({ json: { data: [{ id: 'e1', name: 'Luis Hernández' }], next_cursor: null } }));
  await page.route(/\/api\/assets/, (route) => {
    const [request, { pathname, search }] = [route.request(), new URL(route.request().url())];
    if (request.method() !== 'GET') { server.sent.push({ method: request.method(), path: pathname, body: request.postDataJSON() }); return route.fulfill({ status: 201, json: mixer }); }
    if (pathname === '/api/assets') { server.asked.push(search); return route.fulfill({ json: { data: [{ ...mixer, photo_id: 'f1' }, drill], next_cursor: null } }); }
    return route.fulfill({ json: { ...(pathname.endsWith('t2') ? drill : mixer), photos: [], history } });
  });
  await page.goto(path);
  return server;
}

test('each piece says where it is, who has it and whether its rental is late', async ({ page }) => {
  const server = await open(page, '/inventario/herramienta');
  await expect(page.getByText('Rentada a Obras del Norte').filter({ visible: true })).toBeVisible();
  await expect(page.locator('.cc-badge', { hasText: 'Renta vencida' }).filter({ visible: true })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('Estado').selectOption('Renta vencida');
  await expect.poll(() => server.asked.at(-1)).toBe('?late=true');
  await page.getByLabel('Estado').selectOption('Disponible');
  await expect.poll(() => server.asked.at(-1)).toBe('?status=available');
});

test('a piece shows the thumbnail of its photo in the list', async ({ page }) => {
  await open(page, '/inventario/herramienta');
  await expect(page.locator('img.cc-thumb').filter({ visible: true })).toHaveAttribute('src', '/api/files/f1?size=thumbnail');
  await expect(page.locator('span.cc-thumb').filter({ visible: true })).toHaveCount(1);
});

test('a new piece is saved and then its photo', async ({ page }) => {
  const server = await open(page, '/inventario/herramienta/nueva');
  await page.route('**/api/files**', (route) => {
    server.sent.push({ method: 'POST', path: new URL(route.request().url()).pathname, body: route.request().postDataJSON() });
    return route.fulfill({ status: 201, json: { upload: null } });
  });
  await page.getByLabel('Nombre').fill('Vibrador');
  await page.getByLabel('Valor').fill('10,000');
  await page.getByLabel('Está en').selectOption('Casa García');
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await page.locator('input[type=file]').last().setInputFiles({ name: 'vibrador.png', mimeType: 'image/png', buffer: pixel });
  await expect(page.getByRole('img', { name: 'Foto 1' })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Guardar herramienta' }).click();
  await expect(page).toHaveURL(/\/inventario\/herramienta\/[0-9a-f-]{36}$/);
  expect(server.sent.map(({ path }) => path)).toEqual(['/api/assets', '/api/files']);
  expect(server.sent[1]!.body).toMatchObject({ asset_id: server.sent[0]!.body.id, type: 'image/jpeg' });
});

test('its detail tells what happened to it', async ({ page }) => {
  await open(page, '/inventario/herramienta/t1');
  await expect(page.getByText('De Bodega central a Casa García, con Luis Hernández')).toBeVisible();
  await expect(page.getByText('$15,000.00')).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('a late rental says since when, and what is left to collect', async ({ page }) => {
  await open(page, '/inventario/herramienta/t2', 'admin');
  await expect(page.getByText('Debió regresar el 12 ene 2026.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver su cuenta: faltan $1,500.00' })).toHaveAttribute('href', '/finanzas/cobro/a1');
});

test('a piece is added with its place and who has it, and edited', async ({ page }) => {
  const server = await open(page, '/inventario/herramienta/nueva');
  await page.getByLabel('Nombre').fill('Vibrador');
  await page.getByLabel('Valor').fill('10,000');
  await page.getByLabel('Está en').selectOption('Casa García');
  await page.getByLabel('Responsable').selectOption('Luis Hernández');
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Guardar herramienta' }).click();
  await expect(page).toHaveURL(/\/inventario\/herramienta\/[0-9a-f-]{36}$/);
  expect(server.sent[0]!.body).toEqual({ id: expect.any(String), name: 'Vibrador', serial_number: '', value_cents: 10_000_00, location_id: garcia, responsible_employee_id: 'e1' });
  await page.goto('/inventario/herramienta/t1/editar');
  await page.getByLabel('Valor').fill('14000');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page).toHaveURL(/herramienta\/t1$/);
  expect(server.sent[1]).toEqual({ method: 'PATCH', path: '/api/assets/t1', body: { name: 'Revolvedora 1 saco', serial_number: 'RV-88', value_cents: 14_000_00, version: 3 } });
});

test('a resident sees it, without buttons to change it', async ({ page }) => {
  await open(page, '/inventario/herramienta/t1', 'resident');
  await expect(page.getByText('HER-0012').filter({ visible: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Editar datos' })).toHaveCount(0);
});

const box = async (page: Page, selector: string) => (await page.locator(selector).filter({ visible: true }).first().boundingBox())!;
const where = async (locator: ReturnType<Page['locator']>) => (await locator.boundingBox())!;

test('the list of a phone has its search, two filters side by side and a secondary button after it', async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await open(page, '/inventario/herramienta');
  await expect(page.getByPlaceholder('Buscar herramienta')).toBeVisible();
  const add = page.getByRole('link', { name: 'Agregar herramienta' });
  await expect(add).toHaveClass(/cc-btn--secondary/);
  const badge = page.locator('.cc-links .cc-badge').first();
  expect((await where(badge)).width).toBeLessThan((await box(page, '.cc-links')).width / 2);
  expect((await where(add)).y).toBeGreaterThan((await box(page, '.cc-links')).y);
  expect((await where(page.getByLabel('Estado'))).y).toBe((await where(page.getByLabel('Ubicación'))).y);
});

test('a piece opens with its photo, or a tile without one, then its data and its actions', async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await open(page, '/inventario/herramienta/t1');
  const main = page.getByRole('button', { name: 'Trasladar', exact: true });
  await expect(main).toBeVisible();
  const tile = await where(page.locator('.cc-tool__photo'));
  const data = await where(page.getByRole('region', { name: 'Datos' }));
  expect(data.y).toBeGreaterThan(tile.y + tile.height);
  expect((await where(main)).width).toBeCloseTo(data.width, 0);
  const buttons = page.locator('.cc-tool button').filter({ visible: true });
  await expect(buttons).toHaveText(['Trasladar', 'Dar de baja', 'Mandar a reparar']);
  await expect(page.getByRole('button', { name: 'Dar de baja' })).toHaveClass(/cc-btn--tertiary/);
  await page.route('**/api/assets/t1', (route) => route.fulfill({ json: { ...mixer, status: 'available', photos: [{ id: 'f1', status: 'ready' }], history } }));
  await page.reload();
  await expect(page.locator('img.cc-tool__photo')).toHaveAttribute('src', '/api/files/f1');
  await expect(buttons).toHaveText(['Trasladar', 'Rentar a un tercero', 'Dar de baja', 'Mandar a reparar']);
});

test('a desktop shows the photo beside the data, with its main actions beside the title', async ({ page, isMobile }) => {
  test.skip(isMobile);
  await open(page, '/inventario/herramienta/t1');
  const title = page.locator('.cc-shell__title');
  await expect(title.getByRole('button')).toHaveText(['Dar de baja', 'Trasladar']);
  const data = page.getByRole('region', { name: 'Datos' });
  await expect(data.getByRole('heading', { name: 'Datos' })).toBeVisible();
  await expect(data.locator('.cc-badge')).toHaveText('En uso');
  const [photo, card] = [await where(page.locator('.cc-tool__photo')), await where(data)];
  expect(card.x).toBeGreaterThan(photo.x + photo.width);
  await expect(page.getByRole('button', { name: 'Trasladar', exact: true })).toHaveCount(1);
});

test('a new piece has serial and value side by side, and a phone saves from the bottom', async ({ page, isMobile }) => {
  await open(page, '/inventario/herramienta/nueva');
  expect((await where(page.getByLabel('Número de serie'))).y).toBe((await where(page.getByLabel('Valor'))).y);
  const save = page.getByRole('button', { name: 'Guardar herramienta' });
  await expect(save).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Acción principal' }).getByRole('button')).toHaveCount(isMobile ? 1 : 0);
});

test('the button that saves a piece says that it is saving, on a phone too', async ({ page }) => {
  await open(page, '/inventario/herramienta/nueva');
  let answer = () => {};
  const waiting = new Promise<void>((resolve) => { answer = resolve; });
  await page.route('**/api/assets', async (route) => { await waiting; await route.fulfill({ status: 201, json: {} }); });
  await page.getByLabel('Nombre').fill('Vibrador');
  await page.getByLabel('Valor').fill('10,000');
  await page.getByLabel('Está en').selectOption('Casa García');
  const save = page.getByRole('button', { name: 'Guardar herramienta' });
  await save.click();
  await expect(save).toHaveAttribute('aria-busy', 'true');
  answer();
  await expect(page).toHaveURL(/\/inventario\/herramienta\/[0-9a-f-]{36}$/);
});

test('a manager reads what is left to collect, without a link to an account of the company', async ({ page }) => {
  await open(page, '/inventario/herramienta/t2');
  await expect(page.getByText('Faltan $1,500.00 por cobrar.')).toBeVisible();
  await expect(page.getByRole('link', { name: /Ver su cuenta/ })).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
});
