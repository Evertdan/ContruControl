import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const line = { id: '90000000-0000-4000-8000-000000000001', product_name: 'Cemento gris', unit: 'bultos', quantity: '50', received_quantity: '0' };
const order = { id: '80000000-0000-4000-8000-000000000001', folio: 'PED-2026-0045', status: 'approved', items: [line, { ...line, id: '90000000-0000-4000-8000-000000000002', product_name: 'Grava 3/4', unit: 'm³', quantity: '5' }] };
type Sent = { order_id: string; received_by: string; notes: string | null; items: object[] };

async function open(page: Page, more: object = {}, role = 'resident') {
  const phone = { isOffline: false, refuse: false, sent: [] as Sent[] };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/api/settings/team', (route) => route.fulfill({ json: { items: [{ user_id: 'luis', name: 'Luis Hernández' }, { user_id: 'maria', name: 'María Pérez' }, { user_id: null, name: null }] } }));
  await page.route('**/api/sync/pull**', (route) => (phone.isOffline ? route.abort() : route.fulfill({ json: { changes: [{ type: 'purchase_order', id: order.id, operation: 'upsert', record: { ...order, ...more } }], next_cursor: 'c1', has_more: false, project_ids: [], is_first: true } })));
  await page.route('**/api/sync/push', (route) => {
    if (phone.isOffline) return route.abort();
    const { operations } = route.request().postDataJSON() as { operations: { id: string; payload: Sent }[] };
    phone.sent.push(...operations.map(({ payload }) => payload));
    return route.fulfill({ json: { results: operations.map(({ id }) => (phone.refuse ? { id, status: 'rejected', error: { code: 'INVALID_TRANSITION', message: 'Este pedido se canceló. No se puede recibir.' } } : { id, status: 'applied', record: { id: 'r1' } })) } });
  });
  await page.goto(`/pedidos/recibir?id=${order.id}`);
  return phone;
}
const of = (page: Page, name: string) => page.getByRole('region', { name });
const confirm = (page: Page) => page.getByRole('button', { name: 'Confirmar entrega' }).click();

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
