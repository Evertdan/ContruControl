import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const base = {
  id: 'o1', version: 3, folio: 'PED-2026-0045' as string | null, status: 'pending_approval', status_reason: null as string | null, created_by: 'ana', submitted_by: 'ana' as string | null, required_approver: 'manager' as string | null, supplier_id: 's1', project_id: 'p1' as string | null, place_name: 'Casa García', required_date: null, notes: null,
  tax_rate: '0.16', subtotal_cents: 9_250_00, tax_cents: 1_480_00, total_cents: 10_730_00, supplier: { name: 'Materiales del Centro', contact_name: null, phone: null, email: null, credit_days: 0 },
  created_at: '2026-01-25T17:00:00Z', author: 'Ana', approved_at: null, approver: null, shared: null, receptions: [],
  items: [{ id: 'i1', product_id: 'p1', product_name: 'Cemento gris', unit: 'bulto', quantity: '50', received_quantity: '0', unit_price_cents: 185_00, total_cents: 9_250_00, budget_category: 'Obra negra' }],
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** A phone offers to cancel among the options of the order; a desktop, on the page. */
async function cancel(page: Page) {
  const options = button(page, 'Más opciones');
  if (await options.isVisible()) await options.click();
  return page.getByRole('button', { name: /^Cancelar pedido/ }).filter({ visible: true });
}

async function open(page: Page, more: object = {}, role = 'manager') {
  const server = { order: { ...base, ...more }, sent: [] as { path: string; body: { reason?: string } }[], refusal: undefined as object | undefined };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route(/\/api\/purchase-orders\//, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: server.order });
    const [path, body] = [new URL(route.request().url()).pathname.split('/').at(-1)!, route.request().postDataJSON()];
    server.sent.push({ path, body });
    if (server.refusal) return route.fulfill({ status: 409, json: { error: server.refusal } });
    const status = { submit: 'approved', reopen: 'draft', cancel: 'cancelled', decide: body.decision }[path as 'submit'] as string;
    server.order = { ...server.order, status, status_reason: body.reason ?? null, version: server.order.version + 1 };
    return route.fulfill({ json: server.order });
  });
  await page.goto('/pedidos/o1');
  await expect(page.getByRole('table', { name: 'Materiales' })).toBeVisible();
  return server;
}

test('a manager authorizes, and rejecting asks for the reason', async ({ page }) => {
  const server = await open(page);
  await button(page, 'Rechazar').click();
  await button(page, 'Rechazar pedido').click();
  await expect(page.getByText('Escribe el motivo, de al menos 3 letras.')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await page.getByLabel('Motivo').fill('Pide solo 30');
  await button(page, 'Rechazar pedido').click();
  await expect(page.getByText('Motivo: Pide solo 30')).toBeVisible();
  expect(server.sent).toEqual([{ path: 'decide', body: { version: 3, decision: 'rejected', reason: 'Pide solo 30' } }]);
  await open(page);
  await button(page, 'Autorizar').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Autorizar' }).click();
  await expect(page.getByText('Por recibir', { exact: true })).toBeVisible();
});

test('nobody authorizes their own order, nor one that is for an Admin', async ({ page }) => {
  await open(page, { created_by: 'luis', submitted_by: 'luis' });
  await expect(button(page, 'Autorizar')).toHaveCount(0);
  await expect(await cancel(page)).toBeVisible();
  await open(page, { required_approver: 'admin' });
  await expect(button(page, 'Autorizar')).toHaveCount(0);
  await open(page, { required_approver: 'admin' }, 'admin');
  await expect(button(page, 'Autorizar')).toBeVisible();
});

test('an approved order goes back to draft or is cancelled, until something arrives', async ({ page }) => {
  await open(page, { status: 'approved' });
  await button(page, 'Editar').click();
  await expect(page.getByText(/tendrá que autorizarse otra vez/)).toBeVisible();
  await button(page, 'Regresar a borrador').click();
  await expect(page.getByRole('link', { name: 'Editar', exact: true })).toHaveAttribute('href', '/pedidos/nuevo?id=o1');
  // An exempt project had also committed the VAT.
  await open(page, { status: 'approved', committed_cents: 10_730_00 });
  await (await cancel(page)).click();
  await expect(page.getByText(/Se liberan \$10,730\.00 del presupuesto/)).toBeVisible();
  await page.getByLabel('Motivo').fill('Ya no hace falta');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar pedido' }).click();
  await expect(page.getByText('Motivo: Ya no hace falta')).toBeVisible();
  await expect(await cancel(page)).toHaveCount(0);
  await open(page, { status: 'approved', receptions: [{ id: 'r1', received_at: '2026-01-26T17:00:00Z', receiver: null, needs_review: false, notes: null, files: [], items: [] }] });
  await expect(button(page, 'Editar')).toHaveCount(0);
  await expect(await cancel(page)).toHaveCount(0);
});

test('a resident sends their own draft and corrects it if it is rejected, but not once it is approved', async ({ page }) => {
  const mine = { created_by: 'luis', submitted_by: null, folio: null, status: 'draft', required_approver: null };
  const server = await open(page, mine, 'resident');
  server.refusal = { code: 'VERSION_CONFLICT', message: 'Alguien más cambió este pedido.' };
  await button(page, 'Enviar pedido').click();
  await button(page, 'Enviar').click();
  await expect(page.getByText('Alguien más cambió este pedido.')).toBeVisible();
  await button(page, 'Ver los datos actuales').click();
  server.refusal = undefined;
  await button(page, 'Enviar pedido').click();
  await button(page, 'Enviar').click();
  await expect(await cancel(page)).toHaveCount(0);
  await open(page, { ...mine, status: 'rejected' }, 'resident');
  await expect(button(page, 'Corregir')).toBeVisible();
  await open(page, { ...mine, created_by: 'ana' }, 'resident');
  await expect(button(page, 'Enviar pedido')).toHaveCount(0);
});
