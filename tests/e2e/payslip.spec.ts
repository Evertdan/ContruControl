import { expect, type Page, test } from '@playwright/test';
import { legible as violations } from './legible';

type Box = { x: number; y: number; width: number; height: number };
const id = 'b0000000-0000-4000-8000-000000000001';
const receipt = {
  id, period_id: 'a0000000-0000-4000-8000-000000000001', period_status: 'closed', starts_on: '2026-01-13', ends_on: '2026-01-27', project_name: 'Casa García', name: 'José Martínez', category: 'Oficial albañil',
  full_days: 12, half_days: 1, overtime_hours: '6', gross_cents: 5_300_00, deductions_cents: 300_00, net_cents: 5_000_00, pending_advances_cents: 200_00, signed_at: null as string | null, paid_at: null as string | null, payment: null as object | null,
  lines: [{ kind: 'full', quantity: '12', rate_cents: 400_00, amount_cents: 4_800_00 }, { kind: 'half', quantity: '1', rate_cents: 400_00, amount_cents: 200_00 }, { kind: 'overtime', quantity: '6', rate_cents: 50_00, amount_cents: 300_00 }],
  days: [{ date: '2026-01-13', project_name: 'Casa García', day_fraction: '1', overtime_hours: '2', daily_wage_cents: 400_00, overtime_rate_cents: 50_00 }],
};

async function open(page: Page, more = {}, role = 'accountant') {
  const server = { receipt: { ...receipt, ...more }, sent: [] as { path: string; body: Record<string, unknown> }[], cannotPay: false };
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/storage/firma', (route) => route.fulfill({ status: 200, body: '' }));
  await page.route(/\/api\/(files|payroll-items)(\/.*)?$/, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === 'GET') return route.fulfill({ json: server.receipt });
    const body = route.request().postDataJSON() ?? {};
    server.sent.push({ path, body });
    if (path === '/api/files') return route.fulfill({ status: 201, json: { upload: { url: '/storage/firma', headers: { 'content-type': 'image/png' } } } });
    if (path.endsWith('/sign')) server.receipt.signed_at = '2026-01-28T17:00:00Z';
    if (path.endsWith('/pay')) {
      if (server.cannotPay) return route.abort();
      Object.assign(server.receipt, { paid_at: '2026-01-28T17:01:00Z', payment: { folio: 'MOV-2026-0031', payment_method: body.payment_method } });
    }
    return route.fulfill({ json: server.receipt });
  });
  await page.goto(`/personal/nomina/recibo/${id}`);
  return server;
}
async function sign(page: Page) {
  const pad = page.getByRole('img', { name: 'Área de firma' });
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
}

test('the worker signs, and the net is paid', async ({ page }) => {
  const server = await open(page);
  for (const text of ['12 días × $400.00', '1 medio día de $400.00', '6 h extra × $50.00', '−$300.00', '$5,000.00', '13 ene 2026']) await expect(page.getByText(text, { exact: true })).toBeVisible();
  await expect(page.getByText('Le quedan $200.00 de adelantos por descontar.')).toBeVisible();
  await expect(page.getByText('Antes de impuestos y cuotas. No sustituye la nómina timbrada (CFDI)', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Pagar y guardar firma' }).click();
  await expect(page.getByText('Falta la firma de José Martínez.')).toBeVisible();
  expect(server.sent).toEqual([]);
  expect(await violations(page)).toEqual([]);
  await sign(page);
  await page.getByLabel('Transferencia').check();
  await page.getByRole('button', { name: 'Pagar y guardar firma' }).click();
  await expect(page.getByText(/^Pagado, .*por transferencia\. Salida MOV-2026-0031\.$/)).toBeVisible();
  await expect(page.getByRole('img', { name: 'Área de firma' })).toHaveCount(0);
  const file = server.sent[0]!.body;
  expect(file).toMatchObject({ type: 'image/png', name: 'firma.png' });
  expect(server.sent.slice(1)).toEqual([
    { path: `/api/files/${file.id}/complete`, body: {} },
    { path: `/api/payroll-items/${id}/sign`, body: { signature_file_id: file.id } },
    { path: `/api/payroll-items/${id}/pay`, body: { payment_method: 'transfer' } },
  ]);
});

test('names the rest, the extra hours of each kind and the day of each difference', async ({ page }) => {
  const line = (kind: string, quantity: string, rate_cents: number, amount_cents: number) => ({ kind, quantity, rate_cents, amount_cents });
  await open(page, { lines: [line('full', '6', 480_00, 2_880_00), line('rest', '1', 480_00, 480_00), line('overtime_double', '9', 120_00, 1_080_00), line('overtime_triple', '2', 180_00, 360_00), { ...line('overtime_difference', '1', 60_00, 60_00), date: '2027-01-05' }, { ...line('overtime_difference', '1', 60_00, 60_00), date: '2027-01-06', is_other_project: true }] });
  for (const text of ['6 días × $480.00', 'Descanso semanal', '9 h extra al doble × $120.00', '2 h extra al triple × $180.00', 'Diferencia del 5 ene 2027', 'Diferencia del 6 ene 2027, otra obra']) await expect(page.getByText(text, { exact: true })).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('if only the signature arrives, the pay is what is left', async ({ page }) => {
  const server = await open(page);
  server.cannotPay = true;
  await sign(page);
  await page.getByRole('button', { name: 'Pagar y guardar firma' }).click();
  await expect(page.getByText(/José Martínez ya firmó/)).toBeVisible();
  server.cannotPay = false;
  await page.getByRole('button', { name: 'Registrar pago de $5,000.00' }).click();
  await expect(page.getByText(/^Pagado, /)).toBeVisible();
  expect(server.sent.filter(({ path }) => path.endsWith('/sign'))).toHaveLength(1);
});

test('a receipt of a cancelled period, and one for the manager, are only read', async ({ page }) => {
  await open(page, { period_status: 'cancelled' });
  await expect(page.getByText('Este periodo se canceló. El recibo ya no es válido.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pagar y guardar firma' })).toHaveCount(0);
  await open(page, {}, 'manager');
  await expect(page.getByText('$5,000.00')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pagar y guardar firma' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Recibo en PDF' })).toBeVisible();
});

test('a holiday has its name in the lines and in the days', async ({ page }) => {
  await open(page, { lines: [{ kind: 'holiday', quantity: '1', rate_cents: 480_00, amount_cents: 480_00 }, { kind: 'holiday_worked', quantity: '0.5', rate_cents: 960_00, amount_cents: 480_00 }], days: [{ ...receipt.days[0], date: '2027-01-01', day_fraction: '0.5', is_holiday: true }] });
  for (const text of ['1 festivo × $480.00', 'Medio día festivo trabajado, el doble × $960.00', 'Festivo, medio día trabajado']) await expect(page.getByText(text, { exact: true })).toBeVisible();
});

test('each amount stays beside its concept on a phone', async ({ page, isMobile }) => {
  await open(page, { lines: [{ kind: 'full', quantity: '4', rate_cents: 480_00, amount_cents: 1_920_00 }, { kind: 'holiday_worked', quantity: '1', rate_cents: 960_00, amount_cents: 960_00 }] });
  if (isMobile) await page.setViewportSize({ width: 360, height: 800 });
  // Its box is as tall as its concept: what counts is the lines of its text.
  expect(await page.getByText('$960.00', { exact: true }).evaluate((one) => { const range = document.createRange(); range.selectNodeContents(one); return range.getClientRects().length; })).toBe(1);
  const [name, amount, usual, edge] = await Promise.all([page.getByText(/^1 festivo trabajado/), page.getByText('$960.00', { exact: true }), page.getByText('$1,920.00', { exact: true }), page.locator('.cc-facts').first()].map(async (one) => (await one.boundingBox())!)) as [Box, Box, Box, Box];
  expect(amount.y).toBe(name.y);
  for (const { x, width } of [amount, usual]) expect(Math.abs(x + width - edge.x - edge.width)).toBeLessThan(1);
});
