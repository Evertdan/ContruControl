import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);
/** Whether there is an invoice is always asked. */
const answer = (page: Page, label = 'Sí') => page.getByRole('group', { name: '¿Tienes la factura?' }).getByRole('radio', { name: label }).check();
const pay = (page: Page) => page.getByRole('button', { name: 'Registrar pago' }).click();

async function open(page: Page, path: string, role = 'accountant') {
  const server = {
    account: { id: 'a1', version: 1, supplier_id: 's1', supplier: 'Concretos Hidalgo', project_id: 'p1', project_name: 'Casa García', tax_kind: 'general', order_id: 'o1', order_folio: 'PED-2026-0043', due_date: '2026-01-31', subtotal_cents: 25_000_00, tax_cents: 4_000_00, total_cents: 29_000_00, paid_cents: 0, pending_cents: 29_000_00, status: 'open', payments: [] as Record<string, unknown>[] },
    problem: undefined as object | undefined, sent: [] as { path: string; body: Record<string, unknown> }[],
  };
  await page.clock.setFixedTime(new Date('2026-01-27T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route(/\/api\/payables\/a1/, (route) => {
    const { account } = server;
    if (route.request().method() === 'GET') return route.fulfill({ json: account });
    const [path, body] = [new URL(route.request().url()).pathname.replace('/api/payables/a1', ''), route.request().postDataJSON()];
    server.sent.push({ path, body });
    if (server.problem) return route.fulfill({ status: 409, json: { error: server.problem } });
    if (path === '/payments') {
      const paid = account.paid_cents + body.amount_cents;
      Object.assign(account, { paid_cents: paid, pending_cents: account.total_cents - paid, status: paid === account.total_cents ? 'paid' : 'partial', payments: [{ ...body, version: 1, transaction_id: '70000000-0000-4000-8000-000000000001', cancelled_at: null, cancel_reason: null }, ...account.payments] });
      return route.fulfill({ status: 201, json: account });
    }
    if (path === '/cancel') return route.fulfill({ json: Object.assign(account, { status: 'cancelled', pending_cents: 0 }) });
    Object.assign(account.payments[0]!, { cancelled_at: '2026-01-27T18:00:00Z', cancel_reason: body.reason });
    Object.assign(account, { paid_cents: 0, pending_cents: account.total_cents, status: 'open' });
    return route.fulfill({ json: account });
  });
  await page.goto(path);
  return server;
}

test('a part is paid first, then the rest', async ({ page, isMobile }) => {
  const server = await open(page, '/finanzas/pagar/a1/registrar');
  const amount = page.getByLabel('¿Cuánto pagaste?');
  await expect(amount).toHaveValue('29,000.00');
  await amount.fill('30000');
  await pay(page);
  await expect(page.getByText('El monto es mayor a lo que debes.')).toBeVisible();
  await expect(page.getByText('Indica si tienes la factura.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await amount.fill('9,000');
  await answer(page, 'No');
  await expect(page.getByText('Indica si tienes la factura.')).toBeHidden();
  if (isMobile) await page.getByLabel('Cheque').check();
  else await page.getByLabel('Forma de pago').selectOption({ label: 'Cheque' });
  await pay(page);
  await expect(page.getByText('Pagaste $9,000.00 a Concretos Hidalgo. Quedan $20,000.00 por pagar.')).toBeVisible();
  expect(server.sent).toEqual([{ path: '/payments', body: { id: expect.any(String), amount_cents: 9_000_00, paid_on: '2026-01-27', payment_method: 'check', has_invoice: false } }]);
  await page.goto('/finanzas/pagar/a1/registrar');
  await expect(amount).toHaveValue('20,000.00');
  await answer(page);
  await pay(page);
  await expect(page.getByText('La cuenta de Concretos Hidalgo quedó pagada por $29,000.00.')).toBeVisible();
});

test('a payment is cancelled with its reason, and it is owed again', async ({ page }) => {
  const server = await open(page, '/finanzas/pagar/a1/registrar');
  await answer(page);
  await pay(page);
  await expect(page.getByText('Pago registrado')).toBeVisible();
  await page.goto('/finanzas/pagar/a1');
  await expect(page.getByRole('link', { name: 'Ver el pedido' })).toHaveAttribute('href', '/pedidos/o1');
  await page.getByRole('button', { name: 'Cancelar el pago del 27 ene 2026' }).click();
  const sheet = page.getByRole('dialog', { name: 'Cancelar pago' });
  await sheet.getByLabel('Motivo').fill('El banco lo rechazó');
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Cancelar pago' }).click();
  await expect(page.getByText('El banco lo rechazó')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Registrar pago' })).toBeVisible();
  expect(server.sent.at(-1)!.body).toEqual({ version: 1, reason: 'El banco lo rechazó' });
});

test('if somebody else already paid it, it says so', async ({ page }) => {
  const server = await open(page, '/finanzas/pagar/a1/registrar');
  server.problem = { code: 'INVALID_TRANSITION', message: 'Esta cuenta ya está pagada.' };
  await answer(page);
  await pay(page);
  await expect(page.getByText('Esta cuenta ya está pagada.')).toBeVisible();
  Object.assign(server.account, { paid_cents: 29_000_00, pending_cents: 0, status: 'paid' });
  await page.getByRole('button', { name: 'Ver los datos actuales' }).click();
  await expect(page.getByText('No hay nada por pagar.')).toBeVisible();
});

test('it says when the VAT of a payment becomes a cost of the project', async ({ page, isMobile }) => {
  const server = await open(page, '/finanzas/pagar/a1/registrar');
  const lost = page.getByText('Cuenta de más de $2,000 en efectivo: el IVA no se recupera y se suma al costo.');
  const asked = page.getByText('Sin factura, el IVA de este pago no se recupera y se suma al costo.');
  await expect(asked).toBeVisible();
  // The limit is of the account, whatever part of it is paid.
  await page.getByLabel('¿Cuánto pagaste?').fill('500');
  if (isMobile) await page.getByLabel('Efectivo').check();
  else await page.getByLabel('Forma de pago').selectOption({ label: 'Efectivo' });
  await expect(lost).toBeVisible();
  await expect(asked).toBeHidden();
  expect(await violations(page)).toEqual([]);
  Object.assign(server.account, { tax_kind: 'exempt' });
  await page.reload();
  await expect(page.getByRole('group', { name: '¿Tienes la factura?' })).toBeVisible();
  await expect(page.getByText('no se recupera')).toHaveCount(0);
  // A warehouse is of no project: its material costs more.
  Object.assign(server.account, { tax_kind: null, project_id: null, project_name: null });
  await page.reload();
  await expect(page.getByText('Sin factura, el IVA de este pago no se recupera y sube el costo del material en bodega.')).toBeVisible();
});

test('little cash only loses the VAT of the fuel, and it says so', async ({ page, isMobile }) => {
  const server = await open(page, '/finanzas/pagar/a1/registrar');
  const inCash = async (fuel_tax_cents: number, more = {}) => {
    Object.assign(server.account, { subtotal_cents: 1_000_00, tax_cents: 160_00, total_cents: 1_160_00, pending_cents: 1_160_00, fuel_tax_cents, ...more });
    await page.reload();
    if (isMobile) await page.getByLabel('Efectivo').check();
    else await page.getByLabel('Forma de pago').selectOption({ label: 'Efectivo' });
  };
  const without = page.getByText('Sin factura, el IVA de este pago no se recupera y se suma al costo.');
  await inCash(0);
  await expect(without).toBeVisible();
  await inCash(160_00);
  await expect(page.getByText('Combustible en efectivo: el IVA no se recupera y se suma al costo.')).toBeVisible();
  await inCash(80_00);
  const some = page.getByText('Combustible en efectivo: solo el IVA del combustible no se recupera y se suma al costo.');
  await expect(some).toBeVisible();
  expect(await violations(page)).toEqual([]);
  // Without an invoice, all of it is lost.
  await answer(page, 'No');
  await expect(without).toBeVisible();
  await expect(some).toBeHidden();
  await inCash(80_00, { tax_kind: null, project_id: null, project_name: null });
  await expect(page.getByText('Combustible en efectivo: solo el IVA del combustible no se recupera y sube el costo del material en bodega.')).toBeVisible();
});

const methods = ['Transferencia', 'Efectivo', 'Cheque', 'Tarjeta de débito', 'Tarjeta de crédito'];

test('the form starts with the order and what is owed, and offers transfer first', async ({ page, isMobile }) => {
  await open(page, '/finanzas/pagar/a1/registrar');
  await expect(page.locator('dl.cc-facts > div')).toHaveText(['PedidoPED-2026-0043', 'Saldo$29,000.00']);
  if (isMobile) {
    await expect(page.locator('.cc-choice')).toHaveText([...methods, 'Sí', 'No']);
    await expect(page.getByLabel('Transferencia')).toBeChecked();
    await expect(page.getByLabel('Transferencia')).toHaveCSS('opacity', '0');
    await expect(page.getByRole('link', { name: 'Cancelar' })).toHaveCount(0);
  } else {
    await expect(page.getByLabel('Forma de pago').locator('option')).toHaveText(methods);
    await expect(page.getByLabel('Forma de pago')).toHaveValue('transfer');
    await expect(page.getByRole('radio')).toHaveCount(2);
    await expect(page.getByRole('link', { name: 'Cancelar' })).toHaveAttribute('href', '/finanzas/pagar/a1');
    const [date, method] = await Promise.all([page.getByLabel('Fecha').boundingBox(), page.getByLabel('Forma de pago').boundingBox()]);
    expect(method!.y).toBe(date!.y);
  }
  expect(await violations(page)).toEqual([]);
});

test('each payment of a phone uses the width of its card, with the method on one line', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a narrow screen');
  await page.setViewportSize({ width: 360, height: 780 });
  const server = await open(page, '/finanzas/pagar/a1');
  Object.assign(server.account, { total_cents: 2_000_000_00, paid_cents: 1_250_000_00, pending_cents: 750_000_00, status: 'partial', payments: [{ id: 'p1', version: 1, paid_on: '2026-01-25', amount_cents: 1_250_000_00, payment_method: 'transfer', transaction_id: '70000000-0000-4000-8000-000000000001', cancelled_at: null, cancel_reason: null }] });
  await page.reload();
  const method = page.getByRole('listitem').getByText('Transferencia', { exact: true });
  const [line, row, heading] = await Promise.all([method.boundingBox(), page.locator('ul.cc-divided > li').boundingBox(), page.getByRole('heading', { name: 'Pagos' }).boundingBox()]);
  expect(line!.height).toBeLessThan(30);
  expect(row!.x).toBe(heading!.x);
  expect(row!.width).toBe(heading!.width);
});

test('an Admin cancels an account without payments, and is told that the cost stays', async ({ page }) => {
  const server = await open(page, '/finanzas/pagar/a1', 'admin');
  await page.getByRole('button', { name: 'Cancelar cuenta' }).click();
  const sheet = page.getByRole('dialog', { name: 'Cancelar cuenta' });
  await expect(sheet).toContainText('Ya no le deberás $29,000.00 a Concretos Hidalgo. El material y su costo se quedan en la obra.');
  expect(await violations(page)).toEqual([]);
  await sheet.getByLabel('Motivo').fill('Perdonó la deuda');
  await sheet.getByRole('button', { name: 'Cancelar cuenta' }).click();
  await expect(sheet).toHaveCount(0);
  expect(server.sent).toEqual([{ path: '/cancel', body: { version: 1, reason: 'Perdonó la deuda' } }]);
  for (const name of ['Cancelar cuenta', 'Registrar pago']) await expect(page.getByRole('button', { name }).or(page.getByRole('link', { name }))).toHaveCount(0);
});

test('Accounting is not offered to cancel an account', async ({ page }) => {
  await open(page, '/finanzas/pagar/a1');
  await expect(page.getByRole('link', { name: 'Registrar pago' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancelar cuenta' })).toHaveCount(0);
});
