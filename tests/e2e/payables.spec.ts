import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const hidalgo = { id: 'a1', version: 1, supplier_id: 's1', supplier: 'Concretos Hidalgo', project_id: 'p1', project_name: 'Casa García', order_id: 'o1', order_folio: 'PED-2026-0043', due_date: '2026-01-31', subtotal_cents: 25_000_00, tax_cents: 4_000_00, total_cents: 29_000_00, paid_cents: 0, pending_cents: 29_000_00, status: 'open', due: 'soon' };
const totals = { pending: { count: 1, cents: 29_000_00 }, overdue: { count: 0, cents: 0 }, soon: { count: 1, cents: 29_000_00 } };

async function open(page: Page, path = '/finanzas/pagar', role = 'accountant', rows: object[] = [hidalgo]) {
  const asked: string[] = [];
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/api/payables?*', (route) => { asked.push(new URL(route.request().url()).search); return route.fulfill({ json: { data: rows, next_cursor: null, totals: rows.length > 0 ? totals : { ...totals, pending: { count: 0, cents: 0 } } } }); });
  await page.goto(path);
  return asked;
}

test('what is owed goes by date, with its order and the way to pay it', async ({ page, isMobile }) => {
  const asked = await open(page);
  await expect(page.getByText('$29,000.00').filter({ visible: true }).first()).toBeVisible();
  if (isMobile) await expect(page.getByText('Nada vencido')).toBeVisible();
  else await expect(page.getByRole('link', { name: 'Registrar pago a Concretos Hidalgo' })).toHaveAttribute('href', '/finanzas/pagar/a1/registrar');
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await page.getByRole('button', { name: 'Vencidas' }).click();
  await expect.poll(() => asked.at(-1)).toBe('?view=overdue');
});

test('from a supplier only theirs are shown', async ({ page }) => {
  const supplier = '50000000-0000-4000-8000-000000000001';
  const asked = await open(page, `/finanzas/pagar?proveedor=${supplier}`);
  await expect(page.getByText('Concretos Hidalgo · 1 cuenta').filter({ visible: true })).toBeVisible();
  expect(asked).toEqual([`?view=pending&supplier_id=${supplier}`]);
});

test('a supplier with nothing to pay is not the whole company', async ({ page }) => {
  await open(page, '/finanzas/pagar?proveedor=a0000000-0000-4000-8000-000000000009', 'accountant', []);
  await expect(page.getByText('No le debes nada a este proveedor')).toBeVisible();
  await expect(page.getByText('No debes nada', { exact: true })).toHaveCount(0);
});

test('with nothing to pay it says so, and a manager does not see it', async ({ page }) => {
  await open(page, '/finanzas/pagar', 'accountant', []);
  await expect(page.getByText('No debes nada')).toBeVisible();
  await open(page, '/finanzas/pagar', 'manager');
  await expect(page.getByText('No tienes acceso')).toBeVisible();
  await expect(page.getByText('No debes nada')).toHaveCount(0);
});

test('the total of a desktop is of the whole list, not of the loaded page', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a table of a desktop');
  await open(page);
  await expect(page.locator('tfoot')).toHaveText('Total$29,000.00');
  await page.route('**/api/payables?*', (route) => route.fulfill({ json: { data: [hidalgo], next_cursor: 'more', totals: { ...totals, pending: { count: 3, cents: 48_430_00 } } } }));
  await page.reload();
  await expect(page.locator('tfoot')).toHaveText('Total$48,430.00');
  await page.getByLabel('Buscar por proveedor, obra o pedido').fill('Hidalgo');
  await expect(page.locator('tfoot')).toHaveCount(0);
});
