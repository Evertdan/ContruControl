import { expect, type Page, test } from '@playwright/test';
import { legible as violations } from './legible';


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

test('an advance that no estimate can return is warned before and after collecting it, and offers to cancel the last one', async ({ page }) => {
  const server = await open(page, '/finanzas/cobro/r1', 'manager');
  Object.assign(server.account, { late_advance: { estimate_id: 'e9', folio: 'EST-2026-0009', collected_cents: 0, obstacle: null } });
  await page.goto('/finanzas/cobro/r1/registrar');
  await expect(page.getByText('La última estimación, EST-2026-0009, ya se envió sin descontar este anticipo. Si lo cobras, tu cliente pagaría de más.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  // The server answers what it is worth after collecting it.
  Object.assign(server.account, { late_advance: { estimate_id: 'e9', folio: 'EST-2026-0009', collected_cents: 25_900_00, obstacle: null } });
  await page.getByRole('button', { name: 'Registrar cobro' }).click();
  await expect(page.getByText('Cobro registrado')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Cancelar EST-2026-0009' })).toHaveAttribute('href', '/estimaciones/e9?cancelar=1');
  await expect(page.getByText('Cancélala y hazla de nuevo: descontará el anticipo hasta donde alcance su importe.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  // It stays in the account until it is solved.
  await page.goto('/finanzas/cobro/r1');
  await expect(page.getByText('La última estimación, EST-2026-0009, se envió sin descontar $25,900.00 que ya cobraste de anticipo, sin contar el IVA. Tu cliente pagaría de más.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Cancelar EST-2026-0009' })).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

for (const [who, role, obstacle, said] of [
  ['an accountant', 'accountant', null, 'Pide a un gerente o a un Admin que la cancele para hacerla de nuevo.'],
  ['a project that takes no more estimates', 'manager', 'project', 'La obra no está activa, así que no se puede hacer otra estimación. Acuerda la diferencia con tu cliente.'],
  ['a last estimate with payments', 'manager', 'payments', 'Esa estimación ya tiene cobros, así que no se puede cancelar. Acuerda la diferencia con tu cliente.'],
  ['a last estimate that returns all it can', 'manager', 'full', 'Esa estimación ya descuenta todo lo que vale. Acuerda la diferencia con tu cliente.'],
] as const) {
  test(`${who}: the late advance is told and nothing is offered`, async ({ page }) => {
    const server = await open(page, '/finanzas/cobro/r1', role);
    Object.assign(server.account, { late_advance: { estimate_id: 'e9', folio: 'EST-2026-0009', collected_cents: 100_00, obstacle } });
    await page.goto('/finanzas/cobro/r1');
    await expect(page.getByText(said)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Cancelar EST-2026-0009' })).toHaveCount(0);
  });
}

test('a payment is read whole, and on a phone its actions go under it', async ({ page, isMobile }) => {
  const server = await open(page, '/finanzas/cobro/r1');
  Object.assign(server.account, { paid_cents: 30_044_00, pending_cents: 0, status: 'paid', payments: [{ id: 'c1', version: 1, paid_on: '2026-01-27', amount_cents: 30_044_00, withheld_cents: 0, payment_method: 'transfer', transaction_id: 't1', cancelled_at: null, cancel_reason: null }] });
  await page.reload();
  const row = page.getByRole('region', { name: 'Cobros' }).getByRole('listitem');
  const box = async (one: ReturnType<Page['locator']>) => (await one.boundingBox())!;
  const [day, method, amount] = [row.getByRole('link', { name: '27 ene 2026' }), row.getByText('Transferencia'), row.getByText('$30,044.00')];
  const [print, cancel] = ['Recibo del 27 ene 2026', 'Cancelar el cobro del 27 ene 2026'].map((name) => row.getByRole('button', { name })) as [typeof day, typeof day];
  await expect(cancel).toBeVisible();
  if (!isMobile) return expect((await box(print)).y).toBeLessThan((await box(cancel)).y);
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await violations(page)).toEqual([]);
  expect((await box(print)).y).toBe((await box(cancel)).y);
  expect((await box(print)).y).toBeGreaterThanOrEqual((await box(method)).y + (await box(method)).height);
  const [one, other] = [await box(amount), await box(day)];
  expect(Math.abs(one.y + one.height / 2 - other.y - other.height / 2)).toBeLessThan(2);
  // With the letters of the phone half larger, no word is split.
  await row.evaluate((one) => { const sizes = [...one.querySelectorAll<HTMLElement>('*')].map((each) => [each, parseFloat(getComputedStyle(each).fontSize)] as const); for (const [each, was] of sizes) each.style.fontSize = `${was * 1.5}px`; });
  for (const text of [day, method, amount]) expect(await text.evaluate((each) => { const range = document.createRange(); range.selectNodeContents(each); return new Set([...range.getClientRects()].map(({ top }) => top)).size; })).toBe(1);
});
