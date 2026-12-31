import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const line = { ok_quantity: '60', missing_quantity: '0', damaged_quantity: '0', reason: null as string | null, order_item_id: 'i1', product_name: 'Cemento gris', unit: 'bulto', excess_quantity: '10', excess_decision: null as string | null, excess_decided_by: null as string | null, excess_decider: null as string | null, excess_decided_at: null as string | null };
const cement = { ...line, id: 'x1' };
const gravel = { ...line, id: 'x2', order_item_id: 'i2', product_name: 'Grava 3/4', unit: 'm³', ok_quantity: '6', excess_quantity: '1' };
const reception = { id: 'r1', order_id: 'o1', received_at: '2026-01-26T17:00:00Z', received_by: 'luis', receiver: 'Luis Hernández', created_by: 'luis', needs_review: true, notes: null, files: [], items: [cement, gravel] };
/** The one that arrived first: without it, nothing can be repeated. */
const first = { ...reception, id: 'r0', received_at: '2026-01-25T17:00:00Z', needs_review: false, items: [{ ...cement, id: 'x3', ok_quantity: '50', excess_quantity: '0' }, { ...gravel, id: 'x4', ok_quantity: '5', excess_quantity: '0' }] };
const product = { id: 'i1', product_id: 'p1', product_name: 'Cemento gris', unit: 'bulto', quantity: '50', received_quantity: '60', unit_price_cents: 185_00, total_cents: 9_250_00, budget_category: 'Obra negra' };
const base = {
  id: 'o1', version: 3, folio: 'PED-2026-0045', status: 'received', status_reason: null, created_by: 'ana', submitted_by: 'ana', required_approver: null, supplier_id: 's1', project_id: 'p1' as string | null, place_name: 'Casa García', required_date: null, notes: null,
  tax_rate: '0.16', subtotal_cents: 11_500_00, tax_cents: 1_840_00, total_cents: 13_340_00, supplier: { name: 'Materiales del Centro', contact_name: null, phone: null, email: null, credit_days: 0 },
  created_at: '2026-01-25T17:00:00Z', author: 'Ana', approved_at: '2026-01-25T18:00:00Z', approver: 'María Pérez', shared: null, receptions: [reception, first],
  items: [product, { ...product, id: 'i2', product_id: 'p2', product_name: 'Grava 3/4', unit: 'm³', quantity: '5', received_quantity: '6', unit_price_cents: 450_00, total_cents: 2_250_00 }],
};
type Server = { order: typeof base; sent: { id: string; reception_item_id: string; answer: string }[]; refusal?: { status: number; code: string; message: string }; isLost?: boolean };
/** The order with this answer in the cement, as the server gives it. A delivery that is voided is decided whole. */
const decided = (order: typeof base, answer: string, decider: string | null) => {
  const said = { excess_decision: answer, excess_decided_by: 'maria', excess_decider: decider, excess_decided_at: '2026-01-27T17:00:00.000Z' };
  const isVoided = answer === 'duplicate';
  return { ...order, version: order.version + 1, receptions: [{ ...reception, needs_review: !isVoided, items: [{ ...cement, ...said }, { ...gravel, ...(isVoided && said) }] }, first] };
};

async function open(page: Page, more: object = {}, role = 'manager') {
  const server: Server = { order: { ...base, ...more }, sent: [] };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'maria', profile: { name: 'María' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route(/\/api\/purchase-orders\//, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: server.order });
    expect(new URL(route.request().url()).pathname).toBe('/api/purchase-orders/o1/excess');
    const body = route.request().postDataJSON();
    server.sent.push(body);
    if (server.isLost) { server.isLost = false; return route.abort(); }
    if (server.refusal) return route.fulfill({ status: server.refusal.status, json: { error: { code: server.refusal.code, message: server.refusal.message, request_id: 'x' } } });
    server.order = decided(server.order, body.answer, 'María Pérez');
    return route.fulfill({ json: server.order });
  });
  await page.goto('/pedidos/o1');
  await expect(page.getByRole('region', { name: 'Entregas' })).toBeVisible();
  return server;
}
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);
const decide = (page: Page, what = '10 bultos de más de Cemento gris') => page.getByRole('button', { name: `Decidir sobre ${what}` });
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Material de más' });
const save = (page: Page) => sheet(page).getByRole('button', { name: 'Guardar decisión' });
const arrived = (page: Page) => sheet(page).getByRole('radio', { name: /^Sí llegó de más/ });

for (const [answer, option, effect, said] of [
  ['duplicate', /^Es la misma entrega, registrada dos veces/, 'Se anula esta entrega completa: no se paga ni se carga a la obra y, si entró al inventario, sale.', 'Era la misma entrega, registrada dos veces'],
  ['arrived', /^Sí llegó de más/, 'Se suma a la cuenta por pagar, al precio del pedido y con su IVA, y al costo de la obra. Si entró al inventario, se queda.', 'Sí llegó de más'],
  ['returned', /^Se devolvió al proveedor/, 'El proveedor se lo llevó: no se paga ni se carga a la obra y, si entró al inventario, sale.', 'Se devolvió al proveedor'],
] as const) {
  test(`a manager decides that it is ${answer}, and it stays written`, async ({ page }) => {
    const server = await open(page);
    await expect(decide(page, '1 m³ de más de Grava 3/4')).toBeVisible();
    await decide(page).click();
    await expect(sheet(page).getByText('10 bultos de más de Cemento gris')).toBeVisible();
    await expect(sheet(page).getByText(effect)).toBeVisible();
    // A clipped title still counts as visible.
    await expect(sheet(page).locator('legend')).toHaveCSS('clip-path', 'none');
    await sheet(page).getByRole('radio', { name: option }).check();
    await save(page).click();
    await expect(sheet(page)).toHaveCount(0);
    const deliveries = page.getByRole('region', { name: 'Entregas' });
    await expect(deliveries.getByText(said, { exact: true }).first()).toBeVisible();
    await expect(deliveries.getByText(/^María Pérez · 27 ene 2026/)).toBeVisible();
    await expect(decide(page)).toHaveCount(0);
    await expect(deliveries.getByRole('listitem').filter({ hasText: /^10 bultos de más/ })).toBeFocused();
    const voided = answer === 'duplicate' ? 1 : 0;
    await expect(deliveries.getByText('Anulada: se registró dos veces')).toHaveCount(voided);
    await expect(deliveries.getByText(/^Por revisar/)).toHaveCount(1 - voided);
    await expect(decide(page, '1 m³ de más de Grava 3/4')).toHaveCount(1 - voided);
    expect(await violations(page)).toEqual([]);
    expect(server.sent).toEqual([{ id: expect.stringMatching(/^[0-9a-f-]{36}$/), reception_item_id: 'x1', answer }]);
  });
}

test('a delivery that repeats nothing, or was partly answered, is not offered to be voided', async ({ page }) => {
  const repeated = sheet(page).getByRole('radio', { name: /^Es la misma entrega/ });
  await open(page, { receptions: [reception] });
  await decide(page).click();
  await expect(repeated).toBeDisabled();
  await expect(sheet(page).getByText('No hay otra entrega de este material que pueda estar repetida.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await open(page, decided(base, 'returned', 'Ana'));
  await decide(page, '1 m³ de más de Grava 3/4').click();
  await expect(repeated).toBeDisabled();
  await expect(sheet(page).getByText('Ya se decidió sobre otro material de esta entrega. No se puede anular completa.')).toBeVisible();
  await expect(arrived(page)).toBeEnabled();
});

/** 50 bags were ordered: 30 arrived, were registered twice, and one of the two was voided before `count` more. */
const after = (count: string, answer: object = {}) => {
  const said = { excess_decided_by: 'maria', excess_decider: 'María Pérez', excess_decided_at: '2026-01-27T17:00:00.000Z' };
  const inside = { ...first, items: [{ ...cement, id: 'x3', ok_quantity: '30', excess_quantity: '0' }] };
  const voided = { ...reception, id: 'r2', needs_review: false, items: [{ ...cement, id: 'x5', ok_quantity: '30', ...said, excess_decision: 'duplicate' }] };
  return { receptions: [{ ...reception, items: [{ ...cement, ok_quantity: count, excess_quantity: count, ...said, excess_decided_at: null, excess_decider: null, excess_decided_by: null, ...answer }] }, voided, inside] };
};

test('what fits again in the order is not told as extra', async ({ page }) => {
  await open(page, after('20', { excess_decision: 'arrived', excess_decider: 'María Pérez', excess_decided_at: '2026-01-27T17:00:00.000Z' }));
  const deliveries = page.getByRole('region', { name: 'Entregas' });
  await expect(deliveries.getByText('20 bultos de Cemento gris', { exact: true })).toBeVisible();
  await expect(deliveries.getByText('Cabe en el pedido: se paga como lo demás.')).toBeVisible();
  await expect(deliveries.getByText(/20 bultos de más|Sí llegó de más/)).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
});

test('what fits only in part says how much, and a voided delivery is not the other one', async ({ page }) => {
  await open(page, after('25'));
  await expect(page.getByText('20 bultos caben en el pedido y 5 bultos van de más.')).toBeVisible();
  await decide(page, '25 bultos de Cemento gris').click();
  const panel = page.getByRole('dialog', { name: 'Material por decidir' });
  await expect(panel.getByText('20 bultos caben en el pedido y 5 bultos van de más.')).toBeVisible();
  await expect(panel.getByRole('radio', { name: /^Sí llegó\s*Se suma/ })).toBeEnabled();
  await expect(panel.getByText(/Sí llegó de más/)).toHaveCount(0);
  const { receptions } = after('25');
  await open(page, { receptions: receptions.slice(0, 2) });
  await page.getByRole('button', { name: /^Decidir sobre/ }).click();
  await expect(page.getByRole('radio', { name: /^Es la misma entrega/ })).toBeDisabled();
});

const charged = 'Lo que otras entregas traían de más y ahora quepa en el pedido se cobra.';
for (const [count, gravelCount, times] of [['20', '0', 1], ['25', '0', 0], ['20', '1', 0]] as const) {
  test(`before voiding it says whether ${count} and ${gravelCount} of another delivery will be charged`, async ({ page }) => {
    const [inside, other] = [{ ...first, items: [{ ...cement, id: 'x3', ok_quantity: '30', excess_quantity: '0' }, first.items[1]!] }, { ...reception, id: 'r2', items: [{ ...cement, id: 'x5', ok_quantity: count, excess_quantity: count }, { ...gravel, id: 'x6', ok_quantity: gravelCount, excess_quantity: gravelCount }] }];
    await open(page, { receptions: [other, { ...reception, items: [{ ...cement, ok_quantity: '30' }] }, inside] });
    await decide(page).click();
    await sheet(page).getByRole('radio', { name: /^Es la misma entrega/ }).check();
    await expect(sheet(page).getByText('Se anula:')).toBeVisible();
    await expect(sheet(page).getByText(charged)).toHaveCount(times);
  });
}

test('before voiding it names everything that leaves, and what is in no other delivery', async ({ page }) => {
  await open(page, { receptions: [reception, { ...first, items: [first.items[0]!] }] });
  await decide(page).click();
  await expect(sheet(page).getByText('Se anula:')).toHaveCount(0);
  await sheet(page).getByRole('radio', { name: /^Es la misma entrega/ }).check();
  await expect(sheet(page).getByRole('list', { name: 'Se anula:' }).getByRole('listitem')).toHaveText(['60 bultos de Cemento gris', '6 m³ de Grava 3/4']);
  await expect(sheet(page).getByText('Grava 3/4 no aparece en otra entrega. También se anula.')).toBeVisible();
  await expect(sheet(page).getByText(/^Cemento gris no aparece/)).toHaveCount(0);
  await expect(sheet(page).getByText(charged)).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  await save(page).click();
  await expect(page.getByText('Anulada: se registró dos veces')).toBeVisible();
});

test('it asks for an answer, is accessible and gives the focus back', async ({ page }) => {
  const server = await open(page);
  expect(await violations(page)).toEqual([]);
  await decide(page).click();
  await save(page).click();
  await expect(sheet(page).getByText('Elige qué pasó con el material de más.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await sheet(page).getByRole('button', { name: 'Volver' }).click();
  await expect(decide(page)).toBeFocused();
  expect(server.sent).toEqual([]);
});

test('a refusal says why, and another answer can be given', async ({ page }) => {
  const server = await open(page);
  await decide(page).click();
  await arrived(page).check();
  for (const refusal of [
    { status: 403, code: 'FORBIDDEN', message: 'Con este material el pedido pasa del límite del gerente. Lo decide un Admin.' },
    { status: 409, code: 'INVALID_TRANSITION', message: 'La cuenta por pagar de esta entrega se canceló. No se le puede sumar material.' },
  ]) {
    server.refusal = refusal;
    await save(page).click();
    await expect(sheet(page).getByText(refusal.message)).toBeVisible();
    await expect(arrived(page)).toBeChecked();
  }
  delete server.refusal;
  await sheet(page).getByRole('radio', { name: /^Se devolvió/ }).check();
  await save(page).click();
  await expect(sheet(page)).toHaveCount(0);
});

test('what somebody else already decided is shown at once', async ({ page }) => {
  const server = await open(page);
  await decide(page).click();
  await arrived(page).check();
  server.refusal = { status: 409, code: 'INVALID_TRANSITION', message: 'Alguien ya decidió qué pasó con este material.' };
  server.order = decided(server.order, 'returned', null);
  await save(page).click();
  await expect(sheet(page).getByText('Alguien ya decidió qué pasó con este material.')).toBeVisible();
  await expect(sheet(page).getByText('Se devolvió al proveedor', { exact: true })).toBeVisible();
  await expect(save(page)).toHaveCount(0);
  await sheet(page).getByRole('button', { name: 'Volver' }).click();
  await expect(page.getByText(/^Alguien que ya no está · 27 ene 2026/)).toBeVisible();
  await expect(decide(page)).toHaveCount(0);
});

test('without a signal nothing is sent', async ({ page, context }) => {
  const server = await open(page);
  await decide(page).click();
  await arrived(page).check();
  await context.setOffline(true);
  await expect(sheet(page).getByText('Necesitas conexión para decidir.')).toBeVisible();
  await expect(save(page)).toBeDisabled();
  expect(server.sent).toEqual([]);
  await context.setOffline(false);
  await save(page).click();
  await expect(sheet(page)).toHaveCount(0);
});

test('a lost answer is sent again with the same id, also after closing', async ({ page }) => {
  const server = await open(page);
  server.isLost = true;
  await decide(page).click();
  await arrived(page).check();
  await save(page).click();
  await expect(sheet(page).getByText('Algo falló de nuestro lado. Inténtalo de nuevo.')).toBeVisible();
  await sheet(page).getByRole('button', { name: 'Volver' }).click();
  await decide(page).click();
  await arrived(page).check();
  await save(page).click();
  await expect(sheet(page)).toHaveCount(0);
  expect(server.sent).toHaveLength(2);
  expect(server.sent[1]).toEqual(server.sent[0]);
});

test('who cannot decide sees that it is still to be reviewed', async ({ page }) => {
  for (const role of ['resident', 'accountant']) {
    await open(page, {}, role);
    await expect(page.getByText('10 bultos de más de Cemento gris')).toBeVisible();
    await expect(page.getByText('Falta que un gerente o un Admin decida qué pasó.')).toHaveCount(2);
    await expect(page.getByRole('button', { name: /^Decidir/ })).toHaveCount(0);
  }
  await open(page, { project_id: 'p2' });
  await expect(page.getByRole('button', { name: /^Decidir/ })).toHaveCount(0);
});

test('for a warehouse it says nothing of a project', async ({ page }) => {
  await open(page, { project_id: null, place_name: 'Bodega central' });
  await decide(page).click();
  await expect(sheet(page).getByText('Se anula esta entrega completa: no se paga y, si entró al inventario, sale.')).toBeVisible();
  await expect(sheet(page).getByText('Se suma a la cuenta por pagar, al precio del pedido y con su IVA. Si entró al inventario, se queda.')).toBeVisible();
  await expect(sheet(page).getByText(/obra/)).toHaveCount(0);
});

test('a delivery to review without excess keeps its notice and has nothing to decide', async ({ page }) => {
  await open(page, { status: 'closed', receptions: [{ ...reception, items: [{ ...cement, ok_quantity: '10', damaged_quantity: '2', excess_quantity: '0' }] }] });
  await expect(page.getByText('Por revisar: llegó más de lo que faltaba, o después de cerrar el pedido.')).toBeVisible();
  await expect(page.getByText(/de más de/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Decidir/ })).toHaveCount(0);
});
