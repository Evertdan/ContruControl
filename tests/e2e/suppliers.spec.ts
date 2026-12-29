import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const centro = { id: 's1', version: 1, name: 'Materiales del Centro', contact_name: 'Juan Martínez', phone: '7715550133', email: null, address: null, city: 'Pachuca, Hidalgo', notes: null, archived_at: null as string | null, categories: ['Cemento', 'Varilla'], credit_days: 15 };
const detail = {
  ...centro, price_request: { message: 'Hola, Juan. ¿Me pasas tus precios de cemento y varilla de esta semana?' }, money: { purchases_cents: 156_000_00, owed_cents: 10_730_00, next_due_date: '2026-02-02' },
  orders: { count: 23, latest: [{ id: 'o1', folio: 'PED-2026-0045', status: 'partial', created_on: '2026-01-18', total_cents: 21_460_00 }] },
};
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, path: string, role = 'admin') {
  const seesMoney = role !== 'resident';
  const { money, ...rest } = detail;
  const server = { asked: [] as string[], sent: [] as { method: string; path: string; body: Record<string, unknown> | null }[], refuse: false, supplier: seesMoney ? detail : rest as typeof detail };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/api/products?*', (route) => route.fulfill({ json: { data: [], next_cursor: null } }));
  await page.route(/\/api\/suppliers/, (route) => {
    const [url, method] = [new URL(route.request().url()), route.request().method()];
    if (method === 'GET' && url.pathname === '/api/suppliers') {
      server.asked.push(url.search);
      return route.fulfill({ json: { data: [{ ...centro, ...(seesMoney && { purchases_cents: money.purchases_cents, owed_cents: money.owed_cents }) }], next_cursor: null, categories: ['Cemento', 'Varilla'], totals: { count: 1, ...(seesMoney && { purchases_cents: money.purchases_cents, owed_cents: money.owed_cents }) } } });
    }
    if (method === 'GET') return route.fulfill({ json: server.supplier });
    server.sent.push({ method, path: url.pathname, body: route.request().postDataJSON() });
    if (server.refuse) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos del proveedor.', fields: { credit_days: 'Escribe los días de crédito, o 0 si pagas de contado.' } } } });
    if (url.pathname.endsWith('archive')) server.supplier = { ...server.supplier, archived_at: url.pathname.endsWith('/archive') ? '2026-01-20T00:00:00Z' : null };
    return route.fulfill({ json: { ...server.supplier, id: 's1' } });
  });
  await page.goto(path);
  return server;
}

test('the directory says what each one sells and what is owed, and is filtered', async ({ page }) => {
  const server = await open(page, '/proveedores');
  await expect(page.getByText('$10,730.00').filter({ visible: true }).first()).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await page.getByLabel('Les debo').check();
  await page.getByLabel('Qué venden').selectOption('Cemento');
  await page.getByLabel('Ordenar por').selectOption('balance');
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await expect.poll(() => server.asked.at(-1)).toBe('?balance=owed&category=Cemento&order=balance');
  await expect(page.getByRole('button', { name: 'Filtrar (2)' })).toBeVisible();
});

test('a new one is saved with what it sells and its credit', async ({ page }) => {
  const server = await open(page, '/proveedores/nuevo', 'resident');
  await page.getByLabel('Nombre').fill('Materiales del Centro');
  await page.getByLabel('Persona de contacto').fill('Juan Martínez');
  await page.getByLabel('Teléfono').fill('771 555 0133');
  await page.getByLabel('Qué vende').fill('Cemento, varilla, ');
  await page.getByLabel('Días de crédito').fill('quince');
  server.refuse = true;
  await page.getByRole('button', { name: 'Guardar proveedor' }).click();
  await expect(page.getByText('Escribe los días de crédito, o 0 si pagas de contado.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  server.refuse = false;
  await page.getByLabel('Días de crédito').fill('15');
  await page.getByRole('button', { name: 'Guardar proveedor' }).click();
  await expect(page).toHaveURL('/proveedores/s1');
  expect(server.sent.at(-1)!.body).toMatchObject({ id: server.sent[0]!.body!.id, categories: ['Cemento', 'varilla'], credit_days: 15 });
  await expect(page.getByText('PED-2026-0045')).toBeVisible();
  await expect(page.getByText('Le debes', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Editar', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Archivar' })).toHaveCount(0);
});

test('its detail asks for prices in one touch, and only an Admin archives it', async ({ page }) => {
  await open(page, '/proveedores/s1');
  await expect(page.getByText('Vence el 2 feb 2026').filter({ visible: true })).toBeVisible();
  await expect(page.getByText('Recibido en parte')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'WhatsApp' }).click();
  await expect(page.getByLabel('Mensaje', { exact: true })).toHaveValue(detail.price_request.message);
  await page.getByRole('button', { name: 'Cerrar' }).click();
  await page.getByRole('button', { name: 'Archivar' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archivar' }).click();
  await expect(page.getByText('Este proveedor está archivado.')).toBeVisible();
  await page.getByRole('button', { name: 'Restaurar' }).click();
  await expect(page.getByRole('link', { name: 'Editar', exact: true })).toBeVisible();
});

test('a manager edits it but does not archive it', async ({ page }) => {
  const server = await open(page, '/proveedores/s1', 'manager');
  await expect(page.getByRole('button', { name: 'Archivar' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Editar', exact: true }).click();
  await expect(page.getByLabel('Qué vende')).toHaveValue('Cemento, Varilla');
  await page.getByLabel('Días de crédito').fill('30');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page).toHaveURL('/proveedores/s1');
  expect(server.sent).toMatchObject([{ method: 'PATCH', body: { version: 1, credit_days: 30, categories: ['Cemento', 'Varilla'] } }]);
});

const figures = (page: Page) => page.getByRole('region', { name: 'Importes' });

test('its figures are one card, as rows on a phone and as columns on a desktop', async ({ page, isMobile }) => {
  await open(page, '/proveedores/s1');
  const rows = figures(page).locator('dl > div').filter({ visible: true });
  const order = page.getByRole('link', { name: 'Hacer pedido' });
  if (isMobile) {
    await expect(rows).toHaveText([/^Contacto.*Juan Martínez/, /^Compras.*\$156,000\.00/, /^Pedidos.*23/, /^Crédito.*15 días/, /^Le debes.*\$10,730\.00/]);
    await expect(figures(page).getByText('Con IVA. Vence el 2 feb 2026.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Acción principal' }).getByRole('link', { name: 'Hacer pedido' })).toBeVisible();
    return;
  }
  await expect(page.getByText('Juan Martínez · 771 555 0133 · Pachuca, Hidalgo').filter({ visible: true })).toBeVisible();
  await expect(rows).toHaveText([/^Compras.*23 pedidos, con IVA/, /^Crédito.*Desde que entrega/, /^Le debes.*Vence el 2 feb 2026/]);
  const box = async (at: number) => (await rows.nth(at).boundingBox())!;
  const [bought, credit, owed] = [await box(0), await box(1), await box(2)];
  expect([owed.y, credit.y]).toEqual([bought.y, bought.y]);
  expect(owed.x).toBeGreaterThan(bought.x);
  expect(credit.x).toBeGreaterThan(owed.x);
  await expect(order).toBeVisible();
});

test('without money permission it still says the orders and the credit', async ({ page, isMobile }) => {
  await open(page, '/proveedores/s1', 'resident');
  await expect(figures(page).locator('dl > div').filter({ visible: true })).toHaveText(isMobile ? [/^Contacto/, /^Pedidos.*23/, /^Crédito/] : [/^Pedidos.*23/, /^Crédito/]);
});

test('long names neither overflow the width nor overlap', async ({ page, isMobile }) => {
  await page.setViewportSize(isMobile ? { width: 390, height: 800 } : { width: 1280, height: 900 });
  const long = 'Supercalifragilistico'.repeat(3);
  const server = await open(page, '/proveedores');
  server.supplier = { ...detail, name: `Materiales ${long}`, contact_name: long, city: long };
  await page.route('**/api/products?*', (route) => route.fulfill({ json: { data: [{ id: 'p1', supplier_id: 's1', material_id: 'm1', name: long, unit: 'bulto', current_price_cents: 185_000_000_00, priced_on: '2026-01-20', change_cents: 10_00 }], next_cursor: null } }));
  await page.goto('/proveedores/s1');
  await expect(page.getByText('$185,000,000.00').filter({ visible: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(isMobile ? 390 : 1280);
  if (isMobile) return;
  const box = async (name: string) => (await page.getByRole('region', { name, exact: true }).boundingBox())!;
  const [amounts, prices] = [await box('Importes'), await box('Precios')];
  expect(amounts.y + amounts.height).toBeLessThanOrEqual(prices.y);
  const table = (await page.getByRole('table', { name: 'Precios del proveedor' }).boundingBox())!;
  expect(table.x + table.width).toBeLessThanOrEqual(prices.x + prices.width);
  const title = (await page.getByRole('main').getByRole('heading', { level: 1 }).boundingBox())!;
  const call = (await page.getByRole('button', { name: 'Llamar' }).boundingBox())!;
  // Beside the title, or under it when the name takes the whole width.
  expect(call.x >= title.x + title.width || call.y >= title.y + title.height).toBe(true);
});
