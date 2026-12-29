import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const item = { id: 'i1', product_id: 'p1', product_name: 'Cemento gris', unit: 'bulto', quantity: '50', received_quantity: '20', unit_price_cents: 185_00, total_cents: 9_250_00, budget_category: 'Obra negra' as string | null };
const base = {
  id: 'o1', version: 3, folio: 'PED-2026-0045' as string | null, status: 'partial', status_reason: null as string | null, created_by: 'luis', submitted_by: 'luis', required_approver: null as string | null, supplier_id: 's1', project_id: 'p1' as string | null, place_name: 'Casa García', required_date: '2026-01-30', notes: 'Antes de las 10',
  tax_rate: '0.16', subtotal_cents: 11_500_00, tax_cents: 1_840_00, total_cents: 13_340_00, supplier: { name: 'Materiales del Centro', contact_name: 'Juan Martínez', phone: '7715550133', email: 'ventas@ejemplo.test', credit_days: 15 },
  created_at: '2026-01-25T17:00:00Z', author: 'Luis Hernández', approved_at: '2026-01-25T18:00:00Z', approver: 'María Pérez', shared: null as object | null,
  items: [item, { ...item, id: 'i2', product_id: 'p2', product_name: 'Grava 3/4', unit: 'm³', quantity: '5', received_quantity: '0', unit_price_cents: 450_00, total_cents: 2_250_00 }],
};
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, more: object = {}, role = 'resident', left_out: string[] = []) {
  const server = { order: { ...base, ...more }, sent: [] as { path: string; body: Record<string, unknown> }[] };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route(/\/api\/purchase-orders\//, (route) => {
    const path = new URL(route.request().url()).pathname.split('/').at(-1)!;
    if (route.request().method() === 'GET') return route.fulfill({ json: path === 'copia' ? { ...server.order, id: 'copia', folio: null, status: 'draft' } : server.order });
    server.sent.push({ path, body: route.request().postDataJSON() });
    if (path === 'share') server.order = { ...server.order, shared: { at: '2026-01-25T19:00:00Z', by: 'Luis Hernández', channel: 'whatsapp' } };
    return route.fulfill({ json: path === 'duplicate' ? { id: 'copia', left_out } : {} });
  });
  await page.goto('/pedidos/o1');
  return server;
}

test('the detail says what arrived, what is missing and who decided', async ({ page }) => {
  await open(page);
  for (const text of ['Llegó el 32% de lo que se pidió.', 'Recibido en parte', 'María Pérez', 'Antes de las 10']) await expect(page.getByText(text)).toBeVisible();
  await expect(page.getByRole('row', { name: /Cemento gris/ }).getByRole('cell', { name: /\b30$/ })).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('it is shared with its message ready, and noted', async ({ page, context }) => {
  await context.route('https://wa.me/**', (route) => route.fulfill({ body: 'WhatsApp' }));
  const server = await open(page);
  await page.getByRole('button', { name: 'Compartir' }).click();
  const link = page.getByRole('link', { name: /WhatsApp a/ });
  expect(decodeURIComponent((await link.getAttribute('href'))!)).toBe('https://wa.me/527715550133?text=Hola, Juan. Te comparto el pedido PED-2026-0045 para entregar en Casa García el 30 ene 2026. ¿Me confirmas que lo recibiste?');
  expect(await violations(page)).toEqual([]);
  await link.click();
  await expect(page.getByText('Compartido por WhatsApp')).toBeVisible();
  expect(server.sent).toEqual([{ path: 'share', body: { channel: 'whatsapp' } }]);
});

test('it is repeated, and says what the supplier no longer sells', async ({ page }) => {
  const server = await open(page, {}, 'manager', ['Grava 3/4']);
  await page.getByRole('button', { name: 'Repetir pedido' }).click();
  await expect(page.getByText(/ya no vende: Grava 3\/4\./)).toBeVisible();
  await page.getByRole('button', { name: 'Ver el borrador' }).click();
  await expect(page).toHaveURL('/pedidos/copia');
  expect(server.sent[0]!.path).toBe('duplicate');
});

test('one that waits for approval is not shared, and an accountant only sees the PDF', async ({ page }) => {
  await open(page, { status: 'pending_approval', required_approver: 'admin', approved_at: null, approver: null });
  await expect(page.getByText('Lo autoriza un Admin.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Compartir' })).toHaveCount(0);
  await open(page, {}, 'accountant');
  await expect(page.getByRole('button', { name: 'Ver PDF' })).toBeVisible();
  for (const name of ['Compartir', 'Repetir pedido']) await expect(page.getByRole('button', { name })).toHaveCount(0);
});
