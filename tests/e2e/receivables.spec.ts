import { expect, type Page, test } from '@playwright/test';
import { exportSays } from './exported';
import { legible as violations } from './legible';

const account = (last: number, description: string, more = {}) => ({ id: `r${last}`, version: 1, client_id: 'c1', debtor_name: 'Familia García', project_id: 'p1', project_name: 'Casa García', source_type: 'estimate', description, due_date: '2026-01-29', subtotal_cents: 25_900_00, tax_cents: 4_144_00, total_cents: 30_044_00, paid_cents: 0, pending_cents: 30_044_00, status: 'open', due: 'soon', ...more });
const all = [account(2, 'Estimación EST-2026-0002', { due: 'overdue', due_date: '2026-01-20', total_cents: 85_000_00, pending_cents: 85_000_00 }), account(3, 'Estimación EST-2026-0003'), account(4, 'Segundo anticipo', { due: 'later', due_date: '2026-02-15', project_name: null, project_id: null, debtor_name: 'Familia López' })];
const payments = [
  { id: 'c2', version: 1, paid_on: '2026-01-25', amount_cents: 10_000_00, payment_method: 'transfer', transaction_id: 't2', cancelled_at: null, cancel_reason: null },
  { id: 'c1', version: 1, paid_on: '2026-01-24', amount_cents: 5_000_00, payment_method: 'cash', transaction_id: 't1', cancelled_at: '2026-01-24T18:00:00Z', cancel_reason: 'Era de otra obra' },
];
const seen = (page: Page, text: string | RegExp) => page.getByText(text, typeof text === 'string' ? { exact: true } : {}).filter({ visible: true });

async function open(page: Page, path: string, rows: object[] = all) {
  const asked: URLSearchParams[] = [];
  await page.clock.setFixedTime(new Date('2026-01-27T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'accountant', project_ids: [], limits: {} } } }));
  await page.route('**/api/receivables?*', (route) => {
    asked.push(new URL(route.request().url()).searchParams);
    const isPaid = asked.at(-1)!.get('view') === 'paid';
    return route.fulfill({ json: { data: isPaid ? [] : rows, next_cursor: null, today: '2026-01-27', totals: { pending: { count: rows.length, cents: rows.length && 175_044_00 }, overdue: { count: 1, cents: rows.length && 85_000_00 }, soon: { count: 1, cents: 30_044_00 } } } });
  });
  const message = 'Hola, Ana. La estimación EST-2026-0003 por $20,044.00 vence el 29 ene 2026.';
  await page.route('**/api/receivables/r3', (route) => route.fulfill({ json: { ...account(3, 'Estimación EST-2026-0003', { status: 'partial', paid_cents: 10_000_00, pending_cents: 20_044_00 }), withheld_cents: 0, payments, reminder: { message, url: `https://wa.me/527711234567?text=${encodeURIComponent(message)}` } } }));
  await page.route('**/api/receivables/r9', (route) => route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'No encontramos esta cuenta por cobrar.' } } }));
  await page.goto(path);
  return asked;
}

test('the accounts tell apart what is late and what is due soon', async ({ page }) => {
  const asked = await open(page, '/finanzas/cobro');
  await expect(seen(page, '$175,044.00')).toBeVisible();
  for (const text of ['Vencida', 'Próxima', 'Al corriente', '$85,000.00']) await expect(seen(page, text).first()).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Vencidas' }).click();
  await expect.poll(() => asked.at(-1)!.get('view')).toBe('overdue');
  await page.getByRole('button', { name: 'Pagadas' }).click();
  await expect(page.getByText('Ninguna cuenta coincide')).toBeVisible();
});

test('a phone says what is owed on top and opens each row with an icon of its state', async ({ page, isMobile }) => {
  await open(page, '/finanzas/cobro');
  const rows = page.getByRole('list', { name: 'Cuentas por cobrar' });
  if (!isMobile) {
    await expect(rows).toBeHidden();
    await expect(seen(page, 'Te deben')).toHaveCount(0);
    await expect(seen(page, 'Vence en 7 días')).toBeVisible();
    return;
  }
  const hero = page.locator('.cc-hero');
  await expect(hero).toContainText('Te deben$175,044.00$85,000.00 ya vencidos');
  await expect(seen(page, 'Total')).toHaveCount(0);
  for (const [index, tone] of ['error', 'warning', 'neutral'].entries()) await expect(rows.getByRole('link').nth(index).locator(`.cc-list__icon.cc-tone--${tone} svg`)).toBeVisible();
});

test('a project opens its own accounts, and from there all of them', async ({ page }) => {
  const asked = await open(page, '/finanzas/cobro?obra=p1');
  await expect(page.getByText('Solo de Casa García.')).toBeVisible();
  expect(asked.every((one) => one.get('project_id') === 'p1')).toBe(true);
  await page.getByRole('link', { name: 'Ver todas las obras' }).click();
  await expect(page.getByText('Solo de Casa García.')).toHaveCount(0);
  await expect.poll(() => asked.at(-1)!.has('project_id')).toBe(false);
});

test('without accounts it says where they come from', async ({ page }) => {
  await open(page, '/finanzas/cobro', []);
  await expect(page.getByText('Nadie te debe')).toBeVisible();
});

test('an account shows its payments and a reminder that the person can change', async ({ page }) => {
  await open(page, '/finanzas/cobro/r3');
  for (const text of ['$20,044.00', 'Próxima', '25 ene 2026', 'Transferencia', 'Cancelado']) await expect(seen(page, text).first()).toBeVisible();
  await expect(page.getByText('Era de otra obra')).toBeVisible();
  const list = page.locator('ul.cc-divided');
  await expect(list).toHaveCSS('list-style-type', 'none');
  for (const side of ['margin-top', 'margin-bottom', 'padding-left']) await expect(list).toHaveCSS(side, '0px');
  // The method keeps its whole word, and nothing leaves the row.
  for (const method of await list.locator('p.cc-note').all()) expect((await method.boundingBox())!.height, 'one line').toBeLessThan(30);
  expect(await list.evaluate((one) => one.scrollWidth - one.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Recordar por WhatsApp' }).click();
  const sheet = page.getByRole('dialog', { name: 'Recordar cobro' });
  await sheet.getByLabel('Mensaje').fill('Hola, ¿me confirmas?');
  await expect(sheet.getByRole('link', { name: 'Abrir WhatsApp' })).toHaveAttribute('href', `https://wa.me/527711234567?text=${encodeURIComponent('Hola, ¿me confirmas?')}`);
  expect(await violations(page)).toEqual([]);
  await open(page, '/finanzas/cobro/r9');
  await expect(page.getByText('No encontramos esta cuenta')).toBeVisible();
});

test('the first one owed is reminded from the list of a phone, and a desktop adds them up', async ({ page, isMobile }) => {
  await open(page, '/finanzas/cobro', [{ ...all[1]!, id: 'r3' }, all[2]!]);
  if (!isMobile) {
    await expect(page.getByRole('button', { name: 'Recordar por WhatsApp' })).toHaveCount(0);
    await expect(page.locator('tfoot')).toHaveText('Total$60,088.00');
    return;
  }
  await page.getByRole('button', { name: 'Recordar por WhatsApp' }).click();
  const sheet = page.getByRole('dialog', { name: 'Recordar cobro' });
  await expect(sheet.getByLabel('Mensaje')).toHaveValue(/EST-2026-0003/);
  await expect(sheet.getByRole('link', { name: 'Abrir WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\/527711234567\?text=/);
  expect(await violations(page)).toEqual([]);
});

test('the export says how many accounts go out and what is left of them', async ({ page }) => {
  await open(page, '/finanzas/cobro');
  await exportSays(page, '3 cuentas por cobrar, $145,088.00.');
});
