import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const item = { id: 'i1', product_id: 'p1', product_name: 'Cemento gris', unit: 'bulto', quantity: '50', received_quantity: '20', unit_price_cents: 185_00, total_cents: 9_250_00, budget_category: 'Obra negra' as string | null };
const base = {
  id: 'o1', version: 3, folio: 'PED-2026-0045' as string | null, status: 'partial', status_reason: null as string | null, created_by: 'luis', submitted_by: 'luis', required_approver: null as string | null, supplier_id: 's1', project_id: 'p1' as string | null, place_name: 'Casa García', required_date: '2026-01-30', notes: 'Antes de las 10',
  tax_rate: '0.16', subtotal_cents: 11_500_00, tax_cents: 1_840_00, total_cents: 13_340_00, supplier: { name: 'Materiales del Centro', contact_name: 'Juan Martínez', phone: '7715550133', email: 'ventas@ejemplo.test', credit_days: 15 },
  created_at: '2026-01-25T17:00:00Z', author: 'Luis Hernández', approved_at: '2026-01-25T18:00:00Z', approver: 'María Pérez', shared: null as object | null,
  receptions: [{ id: 'r1', received_at: '2026-01-26T17:00:00Z', receiver: 'Luis Hernández', needs_review: true, notes: 'Traen el resto el viernes', files: [{ id: 'f1', name: 'remision.jpg', type: 'image/jpeg', status: 'ready' }], items: [{ id: 'x1', product_name: 'Cemento gris', unit: 'bulto', ok_quantity: '20', missing_quantity: '28', damaged_quantity: '2', reason: 'Bolsas rotas', excess_quantity: '0', excess_decision: null, excess_decider: null, excess_decided_at: null }] }],
  items: [item, { ...item, id: 'i2', product_id: 'p2', product_name: 'Grava 3/4', unit: 'm³', quantity: '5', received_quantity: '0', unit_price_cents: 450_00, total_cents: 2_250_00 }],
};
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);
/** The order without this delivery, the only one that it had, as the server gives it. */
const voided = (order: typeof base, id: string, void_reason: string): typeof base => ({
  ...order, version: order.version + 1, status: 'approved', items: order.items.map((one) => ({ ...one, received_quantity: '0' })),
  receptions: order.receptions.map((one) => (one.id === id ? { ...one, needs_review: false, voided_at: '2026-01-27T17:00:00.000Z', voided_by: 'luis', voider: 'Luis Hernández', void_reason } : one)),
});

async function open(page: Page, more: object = {}, role = 'resident', left_out: string[] = []) {
  const server = { order: { ...base, ...more }, sent: [] as { path: string; body: Record<string, unknown> }[] } as { order: typeof base; sent: { path: string; body: Record<string, unknown> }[]; refusal?: string; isLost?: boolean; wait?: Promise<void> };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route(/\/api\/purchase-orders\//, async (route) => {
    const [parent, path] = new URL(route.request().url()).pathname.split('/').slice(-2) as [string, string];
    if (route.request().method() === 'GET') return route.fulfill({ json: path === 'copia' ? { ...server.order, id: 'copia', folio: null, status: 'draft' } : server.order });
    server.sent.push({ path, body: route.request().postDataJSON() });
    await server.wait;
    if (server.refusal) return route.fulfill({ status: 409, json: { error: { code: 'INVALID_TRANSITION', message: server.refusal, request_id: 'x' } } });
    if (path === 'void') server.order = voided(server.order, parent, server.sent.at(-1)!.body.reason as string);
    if (server.isLost) { server.isLost = false; return route.abort(); }
    if (path === 'share') server.order = { ...server.order, shared: { at: '2026-01-25T19:00:00Z', by: 'Luis Hernández', channel: 'whatsapp' } };
    return route.fulfill({ json: path === 'duplicate' ? { id: 'copia', left_out } : {} });
  });
  await page.goto('/pedidos/o1');
  return server;
}

const shareButton = (page: Page) => page.getByRole('button', { name: /^(Compartir|WhatsApp)$/ });
const options = (page: Page) => page.getByRole('button', { name: 'Más opciones' });
const row = (page: Page, name: RegExp) => page.getByRole('button', { name }).filter({ visible: true });

test('the order looks as drawn on each size', async ({ page }, info) => {
  await open(page);
  const state = page.getByRole('region', { name: 'Estado' });
  const footer = page.getByRole('region', { name: 'Acción principal' });
  if (info.project.name === 'phone') {
    await expect(state.getByText('Entrega el 30 ene 2026 en Casa García')).toBeVisible({ timeout: 5_000 });
    await expect(footer.getByRole('button', { name: 'WhatsApp' })).toBeVisible();
    await expect(footer.getByRole('link', { name: 'Registrar entrega' })).toBeVisible();
    await expect(options(page)).toBeVisible();
  } else {
    await expect(state.getByText('32%', { exact: true })).toBeVisible({ timeout: 5_000 });
    await expect(state.getByText('Crédito a 15 días')).toBeVisible();
    await expect(options(page)).toBeHidden();
    await expect(footer).toBeHidden();
  }
});

test('long names overflow nothing and the columns do not overlap', async ({ page }, info) => {
  const long = 'Impermeabilizanteacrílicoelastoméricodealtodesempeñoparaazoteas';
  if (info.project.name === 'phone') await page.setViewportSize({ width: 390, height: 800 });
  await open(page, { items: [{ ...item, product_name: long, budget_category: long }] });
  const materials = (await page.getByRole('table', { name: 'Materiales' }).boundingBox())!;
  const tracking = (await page.getByRole('region', { name: 'Seguimiento' }).boundingBox())!;
  if (info.project.name === 'desktop') expect(materials.x + materials.width).toBeLessThanOrEqual(tracking.x);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('the options of a phone offer only what each person may do', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'A desktop has its buttons on the page.');
  await open(page, { status: 'approved', receptions: [] }, 'manager');
  await options(page).click();
  for (const name of [/^Ver PDF/, /^Repetir pedido/, /^Cancelar pedido/]) await expect(row(page, name)).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await row(page, /^Cancelar pedido/).click();
  await expect(page.getByRole('dialog', { name: 'Cancelar pedido' }).getByLabel('Motivo')).toBeVisible();
  await open(page, {}, 'accountant');
  await options(page).click();
  await expect(row(page, /^Ver PDF/)).toBeVisible();
  for (const name of [/^Repetir pedido/, /^Cancelar pedido/]) await expect(row(page, name)).toHaveCount(0);
});

test('the detail says what arrived, what is missing and who decided', async ({ page }, info) => {
  await open(page);
  for (const text of ['Llegó el 32% de lo que se pidió.', 'Recibido en parte', 'María Pérez', 'Antes de las 10']) await expect(page.getByText(text)).toBeVisible();
  const cement = page.getByRole('row', { name: /Cemento gris/ });
  if (info.project.name === 'phone') await expect(cement.getByText('Llegó 20 · Faltan 30')).toBeVisible();
  else await expect(cement.getByRole('cell', { name: /\b30$/ })).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('an approved order without deliveries says that nothing arrived', async ({ page }) => {
  await open(page, { status: 'approved', receptions: [] });
  await expect(page.getByText('Recibido 0% · Sin entregas aún')).toBeVisible();
  await expect(shareButton(page)).toHaveCount(1);
});

test('it is shared with its message ready, and noted', async ({ page, context }) => {
  await context.route('https://wa.me/**', (route) => route.fulfill({ body: 'WhatsApp' }));
  const server = await open(page);
  await shareButton(page).click();
  const link = page.getByRole('link', { name: /^WhatsApp/ });
  expect(decodeURIComponent((await link.getAttribute('href'))!)).toBe('https://wa.me/527715550133?text=Hola, Juan. Te comparto el pedido PED-2026-0045 para entregar en Casa García el 30 ene 2026. ¿Me confirmas que lo recibiste?');
  expect(await violations(page)).toEqual([]);
  await link.click();
  await expect(page.getByText('Compartido por WhatsApp')).toBeVisible();
  expect(server.sent).toEqual([{ path: 'share', body: { channel: 'whatsapp' } }]);
});

test('it is repeated, and says what the supplier no longer sells', async ({ page }, info) => {
  const server = await open(page, {}, 'manager', ['Grava 3/4']);
  if (info.project.name === 'phone') await options(page).click();
  await row(page, /^Repetir pedido/).click();
  await expect(page.getByText(/ya no vende: Grava 3\/4\./)).toBeVisible();
  await page.getByRole('button', { name: 'Ver el borrador' }).click();
  await expect(page).toHaveURL('/pedidos/copia');
  expect(server.sent[0]!.path).toBe('duplicate');
});

test('one that waits for approval is not shared, and an accountant only sees the PDF', async ({ page }, info) => {
  await open(page, { status: 'pending_approval', required_approver: 'admin', approved_at: null, approver: null });
  await expect(page.getByText('Lo autoriza un Admin.')).toBeVisible();
  await expect(shareButton(page)).toHaveCount(0);
  await open(page, {}, 'accountant');
  if (info.project.name === 'phone') await options(page).click();
  await expect(row(page, /^Ver PDF/)).toBeVisible();
  await expect(shareButton(page)).toHaveCount(0);
  await expect(row(page, /^Repetir pedido/)).toHaveCount(0);
});

test('each delivery says who received it, and the rest is closed', async ({ page }) => {
  const server = await open(page);
  const deliveries = page.getByRole('region', { name: 'Entregas' });
  for (const text of ['Recibió Luis Hernández', '20 bultos bien · 2 con daño · faltaron 28', 'Bolsas rotas', 'Traen el resto el viernes']) await expect(deliveries.getByText(text)).toBeVisible();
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

const deliveriesOf = (page: Page) => page.getByRole('region', { name: 'Entregas' });
const askVoid = (page: Page) => deliveriesOf(page).getByRole('button', { name: /^Anular entrega/ });
const voidSheet = (page: Page) => page.getByRole('dialog', { name: 'Anular entrega' });
const confirmVoid = (page: Page) => voidSheet(page).getByRole('button', { name: 'Anular entrega' });
const why = (page: Page) => voidSheet(page).getByLabel('Motivo');

test('a manager voids a delivery with its reason, and the order waits for everything again', async ({ page }, info) => {
  const server = await open(page, {}, 'manager');
  await askVoid(page).click();
  for (const text of [/26 ene 2026/, /Recibió Luis Hernández/, 'Cemento gris', '20 bultos bien · 2 con daño · faltaron 28', 'Seguirá en el historial como anulada. Su material sale de lo recibido y del inventario, su cuenta por pagar se cancela y su costo en la obra se compensa. No se puede deshacer.']) await expect(voidSheet(page).getByText(text)).toBeVisible();
  await confirmVoid(page).click();
  await expect(voidSheet(page).getByText('Escribe el motivo, de al menos 3 letras.')).toBeVisible();
  expect(server.sent).toEqual([]);
  expect(await violations(page)).toEqual([]);
  await why(page).fill('  Era de otra obra  ');
  await confirmVoid(page).click();
  await expect(voidSheet(page)).toHaveCount(0);
  const delivery = deliveriesOf(page).getByRole('listitem', { name: /^Entrega: 26 ene 2026/ });
  await expect(delivery.locator('.cc-badge', { hasText: /^Anulada$/ }).locator('svg')).toBeVisible();
  for (const text of ['Motivo: Era de otra obra', /^Luis Hernández · 27 ene 2026/, 'Recibió Luis Hernández', '20 bultos bien · 2 con daño · faltaron 28']) await expect(delivery.getByText(text)).toBeVisible();
  await expect(delivery).toBeFocused();
  await expect(askVoid(page)).toHaveCount(0);
  expect(server.sent).toEqual([{ path: 'void', body: { reason: 'Era de otra obra' } }]);
  const state = page.getByRole('region', { name: 'Estado' });
  await expect(state.getByText('Por recibir')).toBeVisible();
  await expect(state.getByText('Sin entregas vigentes')).toBeVisible();
  const cement = page.getByRole('row', { name: /Cemento gris/ });
  if (info.project.name === 'phone') await expect(cement.getByText('Llegó 0 · Faltan 50')).toBeVisible();
  else await expect(cement.getByRole('cell', { name: /\b50$/ })).toBeVisible();
  // Its history needs the lines of the order, so it is cancelled but not edited.
  await expect(page.getByRole('button', { name: 'Editar' })).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  if (info.project.name === 'phone') await options(page).click();
  await row(page, /^Cancelar pedido/).click();
  await expect(page.getByRole('dialog', { name: 'Cancelar pedido' }).getByLabel('Motivo')).toBeVisible();
});

test('only an Admin and a manager of the project void a delivery', async ({ page }) => {
  for (const [role, more, count] of [['admin', {}, 1], ['manager', {}, 1], ['manager', { project_id: 'p2' }, 0], ['resident', {}, 0], ['accountant', {}, 0]] as const) {
    await open(page, more, role);
    await expect(deliveriesOf(page).getByText('Recibió Luis Hernández')).toBeVisible();
    await expect(askVoid(page)).toHaveCount(count);
  }
});

test('a refusal to void says why and keeps the reason', async ({ page }) => {
  const server = await open(page, {}, 'admin');
  server.refusal = 'Esta entrega ya tiene pagos. Cancélalos primero en su cuenta por pagar.';
  await askVoid(page).click();
  await why(page).fill('Era de otra obra');
  await confirmVoid(page).click();
  await expect(voidSheet(page).getByText(server.refusal)).toBeVisible();
  await expect(why(page)).toHaveValue('Era de otra obra');
  expect(await violations(page)).toEqual([]);
  delete server.refusal;
  await confirmVoid(page).click();
  await expect(deliveriesOf(page).getByText('Motivo: Era de otra obra')).toBeVisible();
});

test('what somebody else already voided is shown at once', async ({ page }) => {
  const server = await open(page, {}, 'admin');
  await askVoid(page).click();
  await why(page).fill('Era de otra obra');
  server.order = voided(server.order, 'r1', 'La capturó dos veces');
  server.refusal = 'Esta entrega ya está anulada.';
  await confirmVoid(page).click();
  await expect(voidSheet(page).getByText(server.refusal)).toBeVisible();
  await expect(voidSheet(page).getByText('Motivo: La capturó dos veces')).toBeVisible();
  await expect(confirmVoid(page)).toHaveCount(0);
});

test('without a signal nothing is voided, and a lost answer is sent again the same', async ({ page, context }) => {
  const server = await open(page, {}, 'manager');
  await askVoid(page).click();
  await why(page).fill('Era de otra obra');
  await context.setOffline(true);
  await expect(voidSheet(page).getByText('Necesitas conexión para anular.')).toBeVisible();
  await expect(confirmVoid(page)).toBeDisabled();
  await context.setOffline(false);
  server.isLost = true;
  await confirmVoid(page).click();
  await expect(voidSheet(page).getByText('Algo falló de nuestro lado. Inténtalo de nuevo.')).toBeVisible();
  await expect(why(page)).toHaveValue('Era de otra obra');
  await confirmVoid(page).click();
  await expect(voidSheet(page)).toHaveCount(0);
  expect(server.sent).toEqual(Array(2).fill({ path: 'void', body: { reason: 'Era de otra obra' } }));
});

test('a double tap voids once', async ({ page }) => {
  const server = await open(page, {}, 'manager');
  let answer = () => {};
  server.wait = new Promise((resolve) => { answer = resolve; });
  await askVoid(page).click();
  await why(page).fill('Era de otra obra');
  await confirmVoid(page).dblclick();
  await expect(confirmVoid(page)).toHaveAttribute('aria-busy', 'true');
  answer();
  await expect(voidSheet(page)).toHaveCount(0);
  expect(server.sent).toHaveLength(1);
});

test('a delivery voided by each rule says its own reason and waits for no decision', async ({ page }) => {
  const [one] = base.receptions as [(typeof base.receptions)[number]];
  const over = { ...one.items[0]!, order_item_id: 'i1', excess_quantity: '10' };
  const repeated = { ...one, id: 'r2', needs_review: false, received_at: '2026-01-25T17:00:00Z', items: [{ ...over, id: 'x2', excess_decision: 'duplicate', excess_decider: 'María Pérez', excess_decided_at: '2026-01-28T17:00:00.000Z' }] };
  const order = voided({ ...base, receptions: [{ ...one, items: [over] }, repeated] as unknown as typeof base.receptions }, 'r1', 'Era de otra obra');
  await open(page, { ...order, status: 'cancelled' }, 'admin');
  const [byReason, byRule] = [deliveriesOf(page).getByRole('listitem', { name: /26 ene/ }), deliveriesOf(page).getByRole('listitem', { name: /25 ene/ })];
  for (const text of ['Anulada', 'Motivo: Era de otra obra', /^Luis Hernández · 27 ene 2026/, '10 bultos de más de Cemento gris']) await expect(byReason.getByText(text, { exact: true })).toBeVisible();
  for (const text of ['Anulada: se registró dos veces', /^María Pérez · 28 ene 2026/]) await expect(byRule.getByText(text)).toBeVisible();
  await expect(deliveriesOf(page).getByText(/^Falta que|cabe en el pedido/i)).toHaveCount(0);
  await expect(deliveriesOf(page).getByRole('button')).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
});
