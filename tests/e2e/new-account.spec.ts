import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const [garcia, lopez] = [{ id: 'p1', name: 'Casa García' }, { id: 'c1', name: 'Familia López' }];
const exempt = { id: 'p2', name: 'Casa exenta', tax_kind: 'exempt' };
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, path: string) {
  const server = { refuse: false, sent: [] as Record<string, unknown>[], account: { id: 'r1', version: 2, client_id: 'c1', debtor_name: 'Familia López', project_id: null, source_type: 'other', description: 'Madera', due_date: '2026-02-15', subtotal_cents: 1000, tax_cents: 0, total_cents: 1000, paid_cents: 0, withheld_cents: 0, pending_cents: 1000, status: 'open', payments: [], reminder: null } };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'accountant', project_ids: [], limits: {} } } }));
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [garcia, exempt], next_cursor: null } }));
  await page.route('**/api/clients?*', (route) => route.fulfill({ json: { data: [lopez], next_cursor: null } }));
  await page.route(/\/api\/receivables/, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: server.account });
    server.sent.push(route.request().postDataJSON());
    if (server.refuse) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos de la cuenta.', fields: { debtor_name: 'Escribe quién te debe o elige un cliente.', due_date: 'Elige la fecha en que vence.' } } } });
    Object.assign(server.account, route.request().method() === 'PATCH' ? { description: server.sent.at(-1)!.description } : {});
    return route.fulfill({ json: server.account });
  });
  await page.goto(path);
  return server;
}

test('a second advance is owed by the client of its project', async ({ page }) => {
  const server = await open(page, '/finanzas/cobro/nueva');
  await page.getByLabel('Obra', { exact: true }).selectOption('Casa García');
  await page.getByLabel('Descripción').fill('Segundo anticipo');
  await page.getByRole('button', { name: 'Guardar cuenta' }).click();
  await expect(page.getByText('Escribe un monto mayor a cero.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('¿Cuánto te deben?').fill('60,000');
  await page.getByLabel('Vence').fill('2026-02-15');
  await page.getByRole('button', { name: 'Guardar cuenta' }).click();
  await expect(page).toHaveURL(/\/finanzas\/cobro\/[0-9a-f-]{36}$/);
  expect(server.sent).toEqual([{ id: expect.any(String), source_type: 'advance', project_id: 'p1', description: 'Segundo anticipo', due_date: '2026-02-15', total_cents: 60_000_00 }]);
});

test('another account is of a client or of somebody else', async ({ page }) => {
  const server = await open(page, '/finanzas/cobro/nueva');
  await page.getByLabel('Otra cuenta').check();
  await page.getByLabel('Descripción').fill('Venta de madera');
  await page.getByLabel('¿Cuánto te deben?').fill('10');
  server.refuse = true;
  await page.getByRole('button', { name: 'Guardar cuenta' }).click();
  await expect(page.getByText('Escribe quién te debe o elige un cliente.')).toBeVisible();
  server.refuse = false;
  await page.getByLabel('¿Quién te debe?').selectOption('Otra persona o empresa');
  await page.getByLabel('Nombre de quien te debe').fill('Pedro Ruiz');
  await page.getByLabel('Vence').fill('2026-02-15');
  await page.getByLabel('Lleva factura').check();
  await page.getByRole('button', { name: 'Guardar cuenta' }).click();
  await expect(page).toHaveURL(/\/finanzas\/cobro\/[0-9a-f-]{36}$/);
  expect(server.sent.at(-1)).toMatchObject({ source_type: 'other', project_id: null, client_id: null, debtor_name: 'Pedro Ruiz', has_invoice: true, total_cents: 10_00 });
  expect(server.sent[0]!.id).toBe(server.sent[1]!.id);
});

test('its text and its date can change, but not its amount', async ({ page }) => {
  const server = await open(page, '/finanzas/cobro/r1');
  await page.getByRole('button', { name: 'Editar' }).click();
  await page.getByLabel('Descripción').fill('Madera usada');
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Madera usada' })).toBeVisible();
  expect(server.sent).toEqual([{ version: 2, description: 'Madera usada', due_date: '2026-02-15' }]);
});

test('money of an exempt project is asked without VAT', async ({ page }) => {
  for (const path of ['/finanzas/cobro/nueva', '/finanzas/ingreso']) {
    await open(page, path);
    await expect(page.getByText('El total, con IVA.')).toBeVisible();
    await page.getByLabel(/^Obra/).selectOption('Casa exenta');
    await expect(page.getByText('El total, exento de IVA.')).toBeVisible();
    expect(await violations(page)).toEqual([]);
  }
});
