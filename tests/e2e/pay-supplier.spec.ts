import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);
const pay = (page: Page) => page.getByRole('button', { name: 'Registrar pago' }).click();

async function open(page: Page, path: string) {
  const server = {
    account: { id: 'a1', version: 1, supplier_id: 's1', supplier: 'Concretos Hidalgo', project_id: 'p1', project_name: 'Casa García', order_id: 'o1', order_folio: 'PED-2026-0043', due_date: '2026-01-31', subtotal_cents: 25_000_00, tax_cents: 4_000_00, total_cents: 29_000_00, paid_cents: 0, pending_cents: 29_000_00, status: 'open', payments: [] as Record<string, unknown>[] },
    problem: undefined as object | undefined, sent: [] as { path: string; body: Record<string, unknown> }[],
  };
  await page.clock.setFixedTime(new Date('2026-01-27T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'accountant', project_ids: [], limits: {} } } }));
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
    Object.assign(account.payments[0]!, { cancelled_at: '2026-01-27T18:00:00Z', cancel_reason: body.reason });
    Object.assign(account, { paid_cents: 0, pending_cents: account.total_cents, status: 'open' });
    return route.fulfill({ json: account });
  });
  await page.goto(path);
  return server;
}

test('a part is paid first, then the rest', async ({ page }) => {
  const server = await open(page, '/finanzas/pagar/a1/registrar');
  const amount = page.getByLabel('¿Cuánto pagaste?');
  await expect(amount).toHaveValue('29000.00');
  await amount.fill('30000');
  await pay(page);
  await expect(page.getByText('El monto es mayor a lo que debes.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await amount.fill('9,000');
  await page.getByLabel('Cheque').check();
  await pay(page);
  await expect(page.getByText('Pagaste $9,000.00 a Concretos Hidalgo. Quedan $20,000.00 por pagar.')).toBeVisible();
  expect(server.sent).toEqual([{ path: '/payments', body: { id: expect.any(String), amount_cents: 9_000_00, paid_on: '2026-01-27', payment_method: 'check' } }]);
  await page.goto('/finanzas/pagar/a1/registrar');
  await expect(amount).toHaveValue('20000.00');
  await pay(page);
  await expect(page.getByText('La cuenta de Concretos Hidalgo quedó pagada por $29,000.00.')).toBeVisible();
});

test('a payment is cancelled with its reason, and it is owed again', async ({ page }) => {
  const server = await open(page, '/finanzas/pagar/a1/registrar');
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
  await pay(page);
  await expect(page.getByText('Esta cuenta ya está pagada.')).toBeVisible();
  Object.assign(server.account, { paid_cents: 29_000_00, pending_cents: 0, status: 'paid' });
  await page.getByRole('button', { name: 'Ver los datos actuales' }).click();
  await expect(page.getByText('No hay nada por pagar.')).toBeVisible();
});
