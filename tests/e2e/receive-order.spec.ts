import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const line = { id: '90000000-0000-4000-8000-000000000001', product_id: 'p1', unit_price_cents: 185_00, total_cents: 9_250_00, product_name: 'Cemento gris', unit: 'bultos', quantity: '50', received_quantity: '0' };
const order = { id: '80000000-0000-4000-8000-000000000001', folio: 'PED-2026-0045', status: 'approved', items: [line, { ...line, id: '90000000-0000-4000-8000-000000000002', product_id: 'p2', product_name: 'Grava 3/4', unit: 'm³', quantity: '5' }] };
/** What the page of the order asks the server for, besides what the phone keeps. */
const detail = {
  ...order, version: 2, status_reason: null, created_by: 'luis', submitted_by: 'luis', required_approver: null, supplier_id: 's1', project_id: 'p1', place_name: 'Casa García', required_date: null, notes: null, tax_rate: '0.16', subtotal_cents: 18_500_00, tax_cents: 2_960_00, total_cents: 21_460_00,
  supplier: { name: 'Materiales del Centro', contact_name: null, phone: null, email: null, credit_days: 15 }, created_at: '2026-01-25T17:00:00Z', author: 'Luis', approved_at: null, approver: null, shared: null, receptions: [] as object[],
};
const arrived = { id: 'r1', received_at: '2026-01-26T17:00:00Z', receiver: 'Luis Hernández', needs_review: false, notes: null, files: [], items: [] };
type Sent = { order_id: string; received_by: string; notes: string | null; items: object[] };

async function open(page: Page, more: object = {}, role = 'resident', path = `/pedidos/recibir?id=${order.id}`) {
  const phone = { isOffline: false, refuse: false, sent: [] as Sent[] };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route('**/api/settings/team', (route) => route.fulfill({ json: { items: [{ user_id: 'luis', name: 'Luis Hernández' }, { user_id: 'maria', name: 'María Pérez' }, { user_id: null, name: null }] } }));
  await page.route('**/api/sync/pull**', (route) => (phone.isOffline ? route.abort() : route.fulfill({ json: { changes: [{ type: 'purchase_order', id: order.id, operation: 'upsert', record: { ...order, ...more } }, ...['p1', 'p2'].map((id) => ({ type: 'product', id, operation: 'upsert', record: { id, material_id: `m-${id}` } }))], next_cursor: 'c1', has_more: false, project_ids: [], is_first: true } })));
  await page.route('**/api/sync/push', (route) => {
    if (phone.isOffline) return route.abort();
    const { operations } = route.request().postDataJSON() as { operations: { id: string; payload: Sent }[] };
    phone.sent.push(...operations.map(({ payload }) => payload));
    return route.fulfill({ json: { results: operations.map(({ id }) => (phone.refuse ? { id, status: 'rejected', error: { code: 'INVALID_TRANSITION', message: 'Este pedido se canceló. No se puede recibir.' } } : { id, status: 'applied', record: { id: 'r1' } })) } });
  });
  await page.route(/\/api\/purchase-orders\//, (route) => route.fulfill({ json: phone.sent.length > 0 ? { ...detail, status: 'partial', receptions: [arrived] } : detail }));
  await page.goto(path);
  return phone;
}
const of = (page: Page, name: string) => page.getByRole('region', { name });
const confirmButton = (page: Page) => page.getByRole('button', { name: 'Confirmar entrega' });
const confirm = (page: Page) => confirmButton(page).click();

test('a delivery is captured without a signal, with what came damaged', async ({ page }) => {
  const phone = await open(page);
  await expect(of(page, 'Cemento gris').getByLabel('En buen estado')).toHaveValue('50');
  phone.isOffline = true;
  await of(page, 'Grava 3/4').getByLabel('En buen estado').fill('4');
  await of(page, 'Grava 3/4').getByLabel('Dañado').fill('1');
  await expect(page.getByText('Falta 1 m³.')).toBeVisible();
  await of(page, 'Grava 3/4').getByLabel('Motivo (opcional)').fill('Venía con tierra');
  await page.getByLabel('Nota (opcional)').fill('Traen el resto el viernes');
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await confirm(page);
  await expect(page.getByText('Guardada en este dispositivo. El inventario se actualiza al subirla.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver inventario' })).toHaveAttribute('href', '/inventario');
});

test('more than what was missing asks to confirm it', async ({ page }) => {
  const phone = await open(page, {}, 'admin');
  await of(page, 'Cemento gris').getByLabel('En buen estado').fill('60');
  await page.getByLabel('Recibió').selectOption('María Pérez');
  await confirm(page);
  await expect(page.getByText('Solo faltan 50 bultos.')).toBeVisible();
  await page.getByLabel(/Sí, llegó más de lo que faltaba/).check();
  await confirm(page);
  await expect(page.getByText('El inventario ya se actualizó.')).toBeVisible();
  expect(phone.sent).toMatchObject([{ order_id: order.id, received_by: 'maria', notes: null, items: [{ ok_quantity: '60', damaged_quantity: '0' }, { ok_quantity: '5' }] }]);
});

test('one that the server refuses says why and is kept', async ({ page }) => {
  const phone = await open(page);
  phone.refuse = true;
  await confirm(page);
  await expect(page.getByText('Este pedido se canceló. No se puede recibir. Sigue guardada en este dispositivo.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver qué hacer' })).toHaveAttribute('href', '/pendientes');
});

test('nothing is received of an order that is not approved', async ({ page }) => {
  await open(page, { status: 'pending_approval' });
  await expect(page.getByText('Todavía no está autorizado.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirmar entrega' })).toHaveCount(0);
});

const openOrder = (page: Page, role?: string) => open(page, {}, role, `/pedidos/${order.id}`);
const panelOf = (page: Page) => page.getByRole('dialog', { name: 'Registrar entrega' });
const opener = (page: Page) => page.getByRole('button', { name: 'Registrar entrega' });

test('a phone goes from the order to the page of the delivery', async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await openOrder(page);
  await page.getByRole('link', { name: 'Registrar entrega' }).filter({ visible: true }).click();
  await expect(page).toHaveURL(`/pedidos/recibir?id=${order.id}`);
  await expect(confirmButton(page)).toBeVisible();
});

test('a desktop registers the delivery in a panel over the order', async ({ page, isMobile }) => {
  test.skip(isMobile);
  const phone = await openOrder(page, 'admin');
  await opener(page).click();
  const panel = panelOf(page);
  await expect(panel.getByLabel('Cemento gris, llegó')).toHaveValue('50');
  await expect(panel.getByText('Pediste 5 m³')).toBeVisible();
  await expect(panel.getByRole('radio', { name: 'Sí' })).toBeChecked();
  await expect(panel.getByText('Entra al inventario de Casa García y crea la cuenta por pagar.')).toBeVisible();
  const [cement, gravel] = [(await panel.getByLabel('Cemento gris, llegó').boundingBox())!, (await panel.getByLabel('Grava 3/4, llegó').boundingBox())!];
  expect(gravel.y).toBe(cement.y);
  await panel.getByText('Con daños').click();
  await panel.getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(panel.getByText('Escribe cuánto llegó dañado, o elige «Sí».')).toBeVisible();
  expect(phone.sent).toEqual([]);
  await panel.getByLabel('Grava 3/4, en buen estado').fill('4');
  await panel.getByLabel('Grava 3/4, dañado').fill('1');
  await expect(panel.getByText('Falta 1 m³.')).toBeVisible();
  await panel.getByLabel('Recibió').selectOption('María Pérez');
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await panel.getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByText('Entrega registrada. El inventario ya se actualizó.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Entregas' }).getByText('Recibió Luis Hernández')).toBeVisible();
  await expect(page).toHaveURL(`/pedidos/${order.id}`);
  expect(phone.sent).toEqual([{ id: expect.any(String), received_at: expect.any(String), order_id: order.id, received_by: 'maria', notes: null, items: [
    { order_item_id: line.id, ok_quantity: '50', damaged_quantity: '0', reason: null },
    { order_item_id: order.items[1]!.id, ok_quantity: '4', damaged_quantity: '1', reason: null },
  ] }]);
});

test('the panel closes without saving and gives the focus back', async ({ page, isMobile }) => {
  test.skip(isMobile);
  const phone = await openOrder(page);
  const closings = [() => panelOf(page).getByRole('button', { name: 'Cancelar' }).click(), () => panelOf(page).getByRole('button', { name: 'Cerrar' }).click(), () => page.keyboard.press('Escape')];
  for (const close of closings) {
    await opener(page).click();
    await expect(panelOf(page).getByLabel('Cemento gris, llegó')).toHaveValue('50');
    await close();
    await expect(panelOf(page)).toHaveCount(0);
    await expect(opener(page)).toBeFocused();
  }
  await expect(page.getByText('Entrega registrada')).toHaveCount(0);
  expect(phone.sent).toEqual([]);
});

test('without a signal the panel says that the delivery waits in the device', async ({ page, isMobile }) => {
  test.skip(isMobile);
  const phone = await openOrder(page);
  await opener(page).click();
  await expect(panelOf(page).getByLabel('Cemento gris, llegó')).toHaveValue('50');
  phone.isOffline = true;
  await panelOf(page).getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(page.getByText('Entrega registrada. Guardada en este dispositivo. El inventario se actualiza al subirla.')).toBeVisible();
  await expect(panelOf(page)).toHaveCount(0);
  expect(phone.sent).toEqual([]);
});
