import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const item = { id: 'i1', product_id: 'p1', product_name: 'Cemento gris', unit: 'bulto', quantity: '50', received_quantity: '20', unit_price_cents: 185_00, total_cents: 9_250_00, budget_category: 'Obra negra' as string | null };
const base = {
  id: 'o1', version: 3, folio: 'PED-2026-0045' as string | null, status: 'partial', status_reason: null as string | null, created_by: 'luis', submitted_by: 'luis', required_approver: null as string | null, supplier_id: 's1', project_id: 'p1' as string | null, place_name: 'Casa García', required_date: '2026-01-30', notes: 'Antes de las 10',
  tax_rate: '0.16', subtotal_cents: 11_500_00, tax_cents: 1_840_00, total_cents: 13_340_00, supplier: { name: 'Materiales del Centro', contact_name: 'Juan Martínez', phone: '7715550133', email: 'ventas@ejemplo.test', credit_days: 15 },
  created_at: '2026-01-25T17:00:00Z', author: 'Luis Hernández', approved_at: '2026-01-25T18:00:00Z', approver: 'María Pérez', shared: null as object | null,
  receptions: [{ id: 'r1', received_at: '2026-01-26T17:00:00Z', receiver: 'Luis Hernández', needs_review: true, notes: 'Traen el resto el viernes', files: [{ id: 'f1', name: 'remision.jpg', type: 'image/jpeg', status: 'ready' }], items: [{ id: 'x1', product_name: 'Cemento gris', unit: 'bulto', ok_quantity: '20', missing_quantity: '28', damaged_quantity: '2', reason: 'Bolsas rotas' }] }],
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

test('an approved order without deliveries says that nothing arrived', async ({ page }) => {
  await open(page, { status: 'approved', receptions: [] });
  await expect(page.getByText('Recibido 0% · Sin entregas aún')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Compartir' })).toHaveCount(1);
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

test('each delivery says who received it, and the rest is closed', async ({ page }) => {
  const server = await open(page);
  const deliveries = page.getByRole('region', { name: 'Entregas' });
  for (const text of ['Recibió Luis Hernández', '20 bulto bien · 2 con daño · faltaron 28', 'Bolsas rotas', 'Traen el resto el viernes']) await expect(deliveries.getByText(text)).toBeVisible();
  await expect(deliveries.getByRole('link', { name: 'remision.jpg' })).toHaveAttribute('href', '/api/files/f1');
  await deliveries.getByRole('button', { name: 'Cerrar con faltantes' }).click();
  await expect(page.getByText('Ya no se espera lo que falta de Cemento gris, Grava 3/4, y deja de contar en el presupuesto.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  server.order = { ...server.order, status: 'closed', status_reason: 'Ya no lo tienen' };
  await page.getByLabel('Motivo (opcional)').fill('Ya no lo tienen');
  await page.getByRole('button', { name: 'Cerrar pedido' }).click();
  await expect(page.getByText('Motivo: Ya no lo tienen')).toBeVisible();
  expect(server.sent).toEqual([{ path: 'close', body: { version: 3, reason: 'Ya no lo tienen' } }]);
  await expect(page.getByRole('button', { name: 'Cerrar con faltantes' })).toHaveCount(0);
});

test('on a desktop nothing covers the amounts of the materials', async ({ page, isMobile }) => {
  test.skip(isMobile);
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, { items: [{ ...item, product_name: "Concreto premezclado f'c 250", unit_price_cents: 1_900_00, total_cents: 24_700_00, budget_category: 'Cimentación' }] });
  const materials = page.locator('section.cc-card', { has: page.getByRole('table') }).first();
  const card = (await materials.boundingBox())!;
  const table = (await materials.getByRole('table').boundingBox())!;
  const tracking = (await page.getByRole('region', { name: 'Seguimiento' }).boundingBox())!;
  expect(table.x + table.width).toBeLessThanOrEqual(card.x + card.width);
  expect(card.x + card.width <= tracking.x || card.y + card.height <= tracking.y).toBe(true);
});

test('closing an order of a warehouse says nothing of a budget', async ({ page }) => {
  await open(page, { project_id: null, place_name: 'Bodega central' });
  await page.getByRole('button', { name: 'Cerrar con faltantes' }).click();
  await expect(page.getByText('Ya no se espera lo que falta de Cemento gris, Grava 3/4.', { exact: true })).toBeVisible();
});
