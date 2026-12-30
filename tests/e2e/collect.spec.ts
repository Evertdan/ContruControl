import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, path: string, role = 'accountant') {
  const server = {
    account: { id: 'r1', version: 1, client_id: 'c1', debtor_name: 'Familia García', project_id: null, source_type: 'advance', description: 'Anticipo', due_date: '2026-01-29', subtotal_cents: 25_900_00, tax_cents: 4_144_00, total_cents: 30_044_00, paid_cents: 0, withheld_cents: 0, pending_cents: 30_044_00, status: 'open', payments: [] as Record<string, unknown>[], reminder: null },
    problem: undefined as object | undefined, sent: [] as { path: string; body: Record<string, unknown> }[],
  };
  await page.clock.setFixedTime(new Date('2026-01-27T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route(/\/api\/receivables\/r1/, (route) => {
    const { account } = server;
    if (route.request().method() === 'GET') return route.fulfill({ json: account });
    const [path, body] = [new URL(route.request().url()).pathname.replace('/api/receivables/r1', ''), route.request().postDataJSON()];
    server.sent.push({ path, body });
    if (server.problem) return route.fulfill({ status: 422, json: { error: server.problem } });
    if (path === '/payments') {
      const withheld_cents = body.withheld_cents ?? 0;
      const paid = account.paid_cents + body.amount_cents + withheld_cents;
      const payment = { id: body.id, version: 1, paid_on: body.paid_on, amount_cents: body.amount_cents, withheld_cents, payment_method: body.payment_method, transaction_id: '70000000-0000-4000-8000-000000000001', cancelled_at: null, cancel_reason: null };
      Object.assign(account, { paid_cents: paid, withheld_cents: account.withheld_cents + withheld_cents, pending_cents: account.total_cents - paid, status: paid === account.total_cents ? 'paid' : 'partial', payments: [payment, ...account.payments] });
      return route.fulfill({ status: 201, json: { payment, receivable: account } });
    }
    Object.assign(account.payments[0]!, { cancelled_at: '2026-01-27T18:00:00Z', cancel_reason: body.reason });
    Object.assign(account, { paid_cents: 0, withheld_cents: 0, pending_cents: account.total_cents, status: 'open' });
    return route.fulfill({ json: account });
  });
  await page.goto(path);
  return server;
}

test('a part is collected first, then the rest, and the account ends paid', async ({ page }) => {
  const server = await open(page, '/finanzas/cobro/r1/registrar', 'manager');
  const amount = page.getByLabel('¿Cuánto recibiste?');
  await expect(amount).toHaveValue('30044.00');
  await amount.fill('40000');
  await page.getByRole('button', { name: 'Registrar cobro' }).click();
  await expect(page.getByText('El monto es mayor a lo que falta por cobrar.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await amount.fill('10,000');
  await page.getByLabel('Efectivo').check();
  await page.getByRole('button', { name: 'Registrar cobro' }).click();
  await expect(page.getByText('Recibiste $10,000.00. Quedan $20,044.00 por cobrar.')).toBeVisible();
  // The preview opens over a centered panel and keeps its own alignment.
  await page.getByRole('button', { name: 'Compartir recibo' }).click();
  const preview = page.getByRole('dialog', { name: 'Recibo de cobro' });
  await expect(preview.getByRole('heading', { name: 'Recibo de cobro' })).toHaveCSS('text-align', 'start');
  await preview.getByRole('button', { name: /Cerrar|Volver|Regresar/ }).click();
  expect(server.sent[0]).toEqual({ path: '/payments', body: { id: expect.any(String), amount_cents: 10_000_00, paid_on: '2026-01-27', payment_method: 'cash' } });
  await page.goto('/finanzas/cobro/r1/registrar');
  await expect(amount).toHaveValue('20044.00');
  await page.getByRole('button', { name: 'Registrar cobro' }).click();
  await expect(page.getByText('«Anticipo» quedó pagada por $30,044.00.')).toBeVisible();
});

test('the tax that the client withheld settles the account and is seen apart, also when it is cancelled', async ({ page }) => {
  const server = await open(page, '/finanzas/cobro/r1/registrar');
  await page.getByLabel('ISR retenido').fill('323.75');
  await page.getByRole('button', { name: 'Registrar cobro' }).click();
  await expect(page.getByText('Lo recibido y lo retenido suman más de lo que falta por cobrar.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('¿Cuánto recibiste?').fill('29720.25');
  await page.getByRole('button', { name: 'Registrar cobro' }).click();
  await expect(page.getByText('«Anticipo» quedó pagada: recibiste $29,720.25 y te retuvieron $323.75 de ISR.')).toBeVisible();
  expect(server.sent).toMatchObject([{ body: { amount_cents: 29_720_25, withheld_cents: 323_75 } }]);
  await page.goto('/finanzas/cobro/r1');
  const balance = page.getByRole('region', { name: 'Saldo' });
  for (const text of ['Cobrado$29,720.25', 'ISR retenido$323.75', 'Saldo$0.00']) await expect(balance).toContainText(text);
  await expect(page.getByText('ISR retenido: $323.75')).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar el cobro del 27 ene 2026' }).click();
  await expect(page.getByText(/vuelve a deber \$30,044.00/)).toBeVisible();
});

test('another person collected first: it says so and nothing is repeated', async ({ page }) => {
  const server = await open(page, '/finanzas/cobro/r1/registrar');
  await expect(page.getByLabel('¿Cuánto recibiste?')).toBeVisible();
  server.problem = { code: 'VALIDATION_FAILED', message: 'Revisa los datos del cobro.', fields: { amount_cents: 'El monto es mayor a lo que falta por cobrar.' } };
  Object.assign(server.account, { paid_cents: 25_044_00, pending_cents: 5_000_00, status: 'partial' });
  await page.getByRole('button', { name: 'Registrar cobro' }).click();
  await expect(page.getByText('El monto es mayor a lo que falta por cobrar.')).toBeVisible();
  const id = server.sent[0]!.body.id;
  await page.getByRole('button', { name: 'Ver los datos actuales' }).click();
  await expect(page.getByLabel('¿Cuánto recibiste?')).toHaveValue('5000.00');
  expect(id).toEqual(expect.any(String));
});

test('who corrects incomes cancels a payment with its reason, and the client owes it again', async ({ page }) => {
  const server = await open(page, '/finanzas/cobro/r1/registrar');
  await page.getByRole('button', { name: 'Registrar cobro' }).click();
  await expect(page.getByText('Cobro registrado')).toBeVisible();
  await page.goto('/finanzas/cobro/r1');
  await page.getByRole('button', { name: 'Cancelar el cobro del 27 ene 2026' }).click();
  const sheet = page.getByRole('dialog', { name: 'Cancelar cobro' });
  await expect(sheet.getByText(/Familia García vuelve a deber \$30,044.00/)).toBeVisible();
  await sheet.getByLabel('Motivo').fill('El banco lo rechazó');
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Cancelar cobro' }).click();
  await expect(page.getByText('El banco lo rechazó')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Registrar cobro' })).toBeVisible();
  expect(server.sent.at(-1)).toMatchObject({ body: { version: 1, reason: 'El banco lo rechazó' } });
});
