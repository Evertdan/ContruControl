import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);
const save = (page: Page) => page.getByRole('button', { name: 'Guardar ingreso' }).click();
const invalid = (fields: Record<string, string>) => ({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos del ingreso.', fields } } });
const entry = (page: Page) => page.getByRole('link', { name: 'Registrar ingreso' }).filter({ visible: true });

type Answer = { status: number; json: object } | 'lost';
async function open(page: Page, path: string, role = 'accountant') {
  const server = { answers: [] as Answer[], sent: [] as Record<string, unknown>[], asked: [] as string[] };
  await page.clock.setFixedTime(new Date('2026-01-27T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, timezone: 'America/Mexico_City', project_ids: ['p1'], limits: {} } } }));
  // The server only lists the projects that this person reaches.
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [{ id: 'p1', name: 'Casa García' }], next_cursor: null } }));
  await page.route('**/api/finance/summary?**', (route) => route.fulfill({ status: 500, json: {} }));
  await page.route(/\/api\/transactions/, (route) => {
    const request = route.request();
    server.asked.push(request.method());
    if (request.method() === 'GET') return route.fulfill({ json: { data: [], next_cursor: null } });
    server.sent.push(request.postDataJSON());
    const answer = server.answers.shift() ?? { status: 201, json: request.postDataJSON() };
    return answer === 'lost' ? route.abort() : route.fulfill(answer);
  });
  await page.goto(path);
  return server;
}

async function fill(page: Page) {
  await page.getByLabel('¿Cuánto recibiste?').fill('60,000.00');
  await page.getByRole('radio', { name: 'Anticipo' }).check();
  await page.getByLabel(/^Obra/).selectOption('Casa García');
  await page.getByLabel('Descripción').fill('Anticipo de obra');
  await page.getByLabel('Forma de pago').selectOption('Transferencia');
}
const body = { id: expect.stringMatching(/^[0-9a-f-]{36}$/), type: 'income', total_cents: 60_000_00, category: 'advance', project_id: 'p1', description: 'Anticipo de obra', occurred_on: '2026-01-27', payment_method: 'transfer', has_invoice: false };

test('money that came in is saved and shown', async ({ page }) => {
  const server = await open(page, '/finanzas/ingreso');
  await expect(page.getByLabel('Fecha')).toHaveAttribute('max', '2026-01-27');
  await expect(page.getByRole('link', { name: 'Por cobrar', exact: true }).and(page.locator('main a'))).toHaveAttribute('href', '/finanzas/cobro');
  await fill(page);
  await page.getByLabel('Lleva factura').check();
  expect(await violations(page)).toEqual([]);
  await save(page);
  await expect(page).toHaveURL(/\/finanzas\/[0-9a-f-]{36}$/);
  expect(server.sent).toEqual([{ ...body, has_invoice: true }]);
});

test('each wrong field says so, and nothing passes the edge of a narrow phone', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 700 });
  const server = await open(page, '/finanzas/ingreso');
  await save(page);
  await expect(page.getByText('Escribe un monto mayor a cero.')).toBeVisible();
  expect(server.sent).toEqual([]);
  server.answers = [invalid({ category: 'Elige una categoría.', description: 'Escribe al menos 3 letras.', payment_method: 'Elige la forma de pago.' })];
  await page.getByLabel('¿Cuánto recibiste?').fill('10');
  await save(page);
  for (const text of ['Elige una categoría.', 'Escribe al menos 3 letras.', 'Elige la forma de pago.']) await expect(page.getByText(text)).toBeVisible();
  // Without a project it is not asked to have one: who sees the whole company may leave it empty.
  expect(server.sent[0]).toMatchObject({ project_id: null, total_cents: 10_00 });
  await page.getByLabel('Fecha').fill('');
  await save(page);
  await expect(page.getByText('Elige la fecha.')).toBeVisible();
  expect(server.sent).toHaveLength(1);
  expect(await violations(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('without a signal what was typed stays, and sending again is the same income', async ({ page }) => {
  const server = await open(page, '/finanzas/ingreso');
  await fill(page);
  await page.context().setOffline(true);
  server.answers = ['lost'];
  await save(page);
  await expect(page.getByText('Sin conexión. Conéctate a internet e intenta de nuevo.')).toBeVisible();
  await expect(page.getByLabel('¿Cuánto recibiste?')).toHaveValue('60,000.00');
  await expect(page.getByLabel('Descripción')).toHaveValue('Anticipo de obra');
  await page.context().setOffline(false);
  await save(page);
  await expect(page).toHaveURL(/\/finanzas\/[0-9a-f-]{36}$/);
  expect(server.sent).toEqual([body, body]);
  expect(server.sent[0]!.id).toBe(server.sent[1]!.id);
});

test('what was already saved with other data leads to it', async ({ page }) => {
  const server = await open(page, '/finanzas/ingreso');
  await fill(page);
  server.answers = [{ status: 409, json: { error: { code: 'IDEMPOTENCY_CONFLICT', message: 'Ese ingreso ya existe con otros datos.', fields: {} } } }];
  await save(page);
  await expect(page.getByRole('link', { name: 'Ver el ingreso guardado' })).toHaveAttribute('href', `/finanzas/${server.sent[0]!.id}`);
});

test('a manager saves into one of their projects', async ({ page }) => {
  const server = await open(page, '/finanzas/ingreso', 'manager');
  await page.getByLabel('¿Cuánto recibiste?').fill('10');
  server.answers = [invalid({ project_id: 'Elige una obra.' })];
  await expect(page.getByLabel('Obra', { exact: true }).locator('option')).toHaveText(['Elige una obra', 'Casa García']);
  await save(page);
  await expect(page.getByText('Elige una obra.')).toBeVisible();
});

test('a role that records no incomes cannot enter, and is offered no way in', async ({ page }) => {
  const server = await open(page, '/finanzas/ingreso', 'resident');
  await expect(page.getByText('No tienes acceso')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guardar ingreso' })).toHaveCount(0);
  await page.goto('/finanzas/movimientos');
  await expect(page.getByText('Aún no hay movimientos')).toBeVisible();
  await expect(entry(page)).toHaveCount(0);
  expect(server.sent).toEqual([]);
});

for (const path of ['/finanzas', '/finanzas/movimientos']) {
  test(`${path} leads to a new income`, async ({ page }) => {
    await open(page, path, 'manager');
    await expect(entry(page)).toHaveAttribute('href', '/finanzas/ingreso');
    expect(await violations(page)).toEqual([]);
  });
}
