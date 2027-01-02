import { expect, type Locator, type Page, test } from '@playwright/test';
import { legible as violations } from './legible';

const uuid = (kind: number, last: number) => `${kind}0000000-0000-4000-8000-00000000000${last}`;
const [garcia, stopped] = [{ id: uuid(3, 1), name: 'Casa García', status: 'active' }, { id: uuid(3, 2), name: 'Local Centro', status: 'suspended' }];
const place = (last: number, name: string, project_id: string | null) => ({ id: uuid(4, last), name, kind: project_id ? 'project' : 'warehouse', project_id, version: 1, archived_at: null });
const product = (last: number, name: string, unit: string, current_price_cents: number, supplier = 1, more: { priced_on?: string } = {}) => ({ id: uuid(6, last), supplier_id: uuid(5, supplier), name, unit, current_price_cents, version: 1, archived_at: null, ...more });
const budget = { id: garcia.id, categories: [{ id: uuid(7, 1), name: 'Obra negra' }, { id: uuid(7, 2), name: 'Acabados' }], items: [] };
const saved = { id: uuid(8, 1), version: 2, status: 'draft', supplier_id: uuid(5, 1), location_id: uuid(4, 2), required_date: '2026-01-30', notes: 'Antes de las 10', items: [{ id: uuid(9, 1), product_id: uuid(6, 1), budget_category_id: null, quantity: '20', unit_price_cents: 180_00 }] };
type Sent = { id: string; version?: number; items: { quantity: string; unit_price_cents: number; budget_category_id: string | null }[] };

async function open(page: Page, path = '/pedidos/nuevo', { orders = [] as object[], role = 'admin', extra = [] as [string, { id: string }][] } = {}) {
  await page.clock.setFixedTime(new Date('2026-01-25T18:00:00Z'));
  const phone = { isOffline: false, isConflict: false, sent: [] as Sent[], submitted: [] as object[] };
  const records = [['company', { id: 'a', name: 'Prueba', tax_rate: '0.16', auto_approve_limit_cents: 2_000_00, manager_approve_limit_cents: 10_000_00 }], ['project', garcia], ['project', stopped], ['budget', budget], ['place', place(1, 'Casa García', garcia.id)], ['place', place(2, 'Bodega Norte', null)], ['place', place(3, 'Local Centro', stopped.id)],
    ['supplier', { id: uuid(5, 1), name: 'Materiales del Centro', archived_at: null }], ['supplier', { id: uuid(5, 2), name: 'Ferretería López', archived_at: null }], ['product', product(1, 'Cemento gris', 'bulto', 185_00)], ['product', product(2, 'Grava 3/4', 'm³', 450_00)], ['product', product(3, 'Clavo', 'kg', 40_00, 2)], ...extra, ...orders.map((one) => ['purchase_order', one])] as [string, { id: string }][];
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [garcia.id], limits: { auto_approve_limit_cents: 2_000_00, manager_approve_limit_cents: 10_000_00 } } } }));
  await page.route('**/api/sync/pull**', (route) => (phone.isOffline ? route.abort() : route.fulfill({ json: { changes: records.map(([type, record]) => ({ type, id: record.id, operation: 'upsert', record })), next_cursor: 'c1', has_more: false, project_ids: [garcia.id, stopped.id], is_first: true } })));
  await page.route('**/api/sync/push', (route) => {
    if (phone.isOffline) return route.abort();
    const { operations } = route.request().postDataJSON() as { operations: { id: string; payload: Sent }[] };
    phone.sent.push(...operations.map(({ payload }) => payload));
    return route.fulfill({ json: { results: operations.map(({ id, payload }) => (phone.isConflict ? { id, status: 'conflict', error: { code: 'VERSION_CONFLICT', message: 'Alguien cambió este pedido.' }, current: { ...saved, version: 9 } } : { id, status: 'applied', record: { ...payload, version: 1, status: 'draft' } })) } });
  });
  await page.route('**/api/purchase-orders/**', (route) => {
    if (phone.isOffline) return route.abort();
    if (route.request().method() === 'POST') phone.submitted.push(route.request().postDataJSON());
    return route.fulfill({ json: { id: 'o', version: 4, status: 'draft' } });
  });
  await page.goto(path);
  return phone;
}
const panel = (page: Page) => page.getByRole('dialog', { name: 'Agregar material' });
async function add(page: Page, name: RegExp) {
  await page.getByRole('button', { name: 'Agregar material' }).click();
  const material = panel(page).getByLabel('Material', { exact: true });
  await material.selectOption((await material.locator('option').filter({ hasText: name }).getAttribute('value'))!);
  await panel(page).getByRole('button', { name: 'Agregar', exact: true }).click();
}
const box = async (locator: Locator) => (await locator.boundingBox())!;
/** Controls that cover each other, and what goes past the sides of the screen. */
const broken = (page: Page) => page.evaluate(() => {
  const seen = [...document.querySelectorAll('main :is(input, select, textarea, button, h2, dl, .cc-alert), .cc-shell__title h1')].map((one) => [one, one.getBoundingClientRect()] as const).filter(([, at]) => at.width > 1 && at.height > 1);
  const name = (one: Element) => `${one.tagName} ${one.getAttribute('aria-label') ?? one.textContent?.slice(0, 30)}`;
  const outside = seen.filter(([, at]) => at.left < 0 || at.right > document.documentElement.clientWidth + 0.5).map(([one]) => name(one));
  const covered = seen.flatMap(([one, a], place) => seen.slice(place + 1).filter(([other, b]) => !one.contains(other) && !other.contains(one) && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1).map(([other]) => `${name(one)} / ${name(other)}`));
  return [...outside, ...covered, ...(document.documentElement.scrollWidth > document.documentElement.clientWidth ? ['the page scrolls sideways'] : [])];
});

test('an order for a project says the part of each material, its total, and is sent', async ({ page }) => {
  const phone = await open(page, `/pedidos/nuevo?obra=${garcia.id}`);
  await expect(page.getByLabel('Para', { exact: true })).toHaveValue(uuid(4, 1));
  await expect(page.getByLabel('Para', { exact: true }).locator('option', { hasText: 'Local Centro' })).toHaveCount(0);
  await page.getByLabel('Proveedor', { exact: true }).selectOption('Materiales del Centro');
  await page.getByRole('button', { name: 'Agregar material' }).click();
  await expect(panel(page).getByLabel('Material', { exact: true }).locator('option', { hasText: 'Clavo' })).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Cancelar' }).click();
  await expect(panel(page)).toHaveCount(0);
  await add(page, /Cemento gris/);
  await page.getByRole('button', { name: 'Crear pedido' }).click();
  await expect(page.getByText('Escribe una cantidad mayor que cero.')).toBeVisible();
  await expect(page.getByRole('row', { name: /Cemento gris/ }).getByText('Elige una partida.')).toBeVisible();
  await page.getByLabel('Cantidad, bulto').fill('50');
  await page.getByLabel('Partida').selectOption('Obra negra');
  await add(page, /Grava/);
  await page.getByLabel('Cantidad, m³').fill('5');
  await expect(page.getByText('$13,340.00')).toBeVisible();
  await expect(page.getByText('Como Admin, queda autorizado al crearlo.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Crear pedido' }).click();
  await expect(page).toHaveURL(/\/pedidos\/[0-9a-f-]{36}$/);
  expect(phone.sent.at(-1)!.items).toMatchObject([{ quantity: '50', unit_price_cents: 185_00, budget_category_id: uuid(7, 1) }, { quantity: '5', unit_price_cents: 450_00, budget_category_id: uuid(7, 1) }]);
  expect(phone.submitted).toEqual([{ version: 4 }]);
});

test('trying again shows the order when only its answer was lost', async ({ page }) => {
  const phone = await open(page, `/pedidos/nuevo?obra=${garcia.id}`);
  let status = 'draft';
  await page.route('**/api/purchase-orders/**', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { id: 'o', version: status === 'draft' ? 4 : 5, status } });
    phone.submitted.push(route.request().postDataJSON());
    // The server refuses to send an order that already has its folio.
    if (status !== 'draft') return route.fulfill({ status: 409, json: { error: { code: 'INVALID_TRANSITION', message: 'Este pedido ya se envió.' } } });
    status = 'approved';
    return route.abort();
  });
  await page.getByLabel('Proveedor', { exact: true }).selectOption('Materiales del Centro');
  await add(page, /Cemento gris/);
  await page.getByLabel('Cantidad, bulto').fill('50');
  await page.getByLabel('Partida').selectOption('Obra negra');
  await page.getByRole('button', { name: 'Crear pedido' }).click();
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page).toHaveURL(/\/pedidos\/[0-9a-f-]{36}$/);
  expect(phone.submitted).toEqual([{ version: 4 }]);
});

test('without a signal it stays as a draft, also with nothing in it yet', async ({ page }) => {
  const phone = await open(page, '/pedidos/nuevo', { role: 'manager' });
  await page.getByLabel('Proveedor', { exact: true }).selectOption('Materiales del Centro');
  await page.getByLabel('Para', { exact: true }).selectOption('Bodega Norte');
  await add(page, /Cemento gris/);
  await expect(page.getByLabel('Partida')).toHaveCount(0);
  await page.getByLabel('Cantidad, bulto').fill('50');
  await expect(page.getByText(/Lo autoriza un administrador/)).toBeVisible();
  await page.getByRole('button', { name: 'Quitar Cemento gris' }).click();
  phone.isOffline = true;
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Guardado en este dispositivo')).toBeVisible();
  expect(phone.submitted).toEqual([]);
});

test('one that waited for a signal stays as a draft when it arrives', async ({ page }) => {
  const phone = await open(page);
  await page.getByLabel('Proveedor', { exact: true }).selectOption('Materiales del Centro');
  await page.getByLabel('Para', { exact: true }).selectOption('Bodega Norte');
  await add(page, /Cemento gris/);
  await page.getByLabel('Cantidad, bulto').fill('50');
  phone.isOffline = true;
  const failed = page.waitForEvent('requestfailed', (request) => request.url().includes('/api/sync/'));
  await page.getByRole('button', { name: 'Crear pedido' }).click();
  await expect(page.getByText('Guardado en este dispositivo')).toBeVisible();
  await failed;
  phone.isOffline = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('Borrador guardado')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver pedido' })).toBeVisible();
  expect(phone.sent).toHaveLength(1);
  expect(phone.submitted).toEqual([]);
});

test('a draft opens with the price it had, and one that somebody else changed is kept as another', async ({ page }) => {
  const phone = await open(page, `/pedidos/nuevo?id=${saved.id}`, { orders: [saved] });
  await expect(page.getByLabel('Precio', { exact: true })).toHaveValue('180.00');
  await expect(page.getByLabel('Proveedor', { exact: true })).toBeDisabled();
  await page.getByLabel('Cantidad, bulto').fill('25');
  phone.isConflict = true;
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Alguien más cambió este pedido')).toBeVisible();
  expect(phone.sent.at(-1)).toMatchObject({ id: saved.id, version: 2 });
  await page.getByRole('link', { name: 'Ver qué hacer' }).click();
  phone.isConflict = false;
  await page.getByRole('button', { name: 'Guardar lo mío como otro pedido' }).click();
  await expect.poll(() => phone.sent.at(-1)!.id).not.toBe(saved.id);
  expect(phone.sent.at(-1)).toMatchObject({ items: [{ quantity: '25' }] });
});

test('one that was already sent is not edited here', async ({ page }) => {
  await open(page, `/pedidos/nuevo?id=${saved.id}`, { orders: [{ ...saved, status: 'approved' }] });
  await expect(page.getByText('Este pedido ya no es un borrador')).toBeVisible();
});

test('from a material that runs out, its supplier, its place and its price are ready', async ({ page }) => {
  await open(page, `/pedidos/nuevo?proveedor=${uuid(5, 1)}&producto=${uuid(6, 1)}&lugar=${uuid(4, 2)}`);
  await expect(page.getByLabel('Para', { exact: true })).toHaveValue(uuid(4, 2));
  await expect(page.getByLabel('Proveedor', { exact: true })).toHaveValue(uuid(5, 1));
  await expect(page.getByRole('row', { name: /Cemento gris/ })).toBeVisible();
  await page.getByLabel('Cantidad, bulto').fill('10');
  await expect(page.getByText('$2,146.00').filter({ visible: true }).first()).toBeVisible();
});

test('the panel adds a material with its quantity, price and part, and says the price of the supplier', async ({ page }) => {
  await open(page, `/pedidos/nuevo?obra=${garcia.id}&proveedor=${uuid(5, 1)}`);
  await page.getByRole('button', { name: 'Agregar material' }).click();
  await expect(panel(page).getByText('Último precio de Materiales del Centro: $185.00.')).toBeVisible();
  await panel(page).getByLabel('Cantidad').fill('40');
  await panel(page).getByLabel('Precio', { exact: true }).fill('95');
  await panel(page).getByLabel('Partida').selectOption('Acabados');
  expect(await violations(page)).toEqual([]);
  await panel(page).getByRole('button', { name: 'Agregar', exact: true }).click();
  await expect(page.getByLabel('Cantidad, bulto')).toHaveValue('40');
  await expect(page.getByLabel('Precio', { exact: true })).toHaveValue('95');
  await expect(page.getByLabel('Partida')).toHaveValue(uuid(7, 2));
  await expect(page.getByRole('region', { name: 'Total' }).getByText('$4,408.00')).toBeVisible();
});

test('the panel says the day of the last price, also without a signal', async ({ page }) => {
  const phone = await open(page, `/pedidos/nuevo?proveedor=${uuid(5, 1)}`, { extra: [['product', product(4, 'Varilla 3/8', 'pza', 95_00, 1, { priced_on: '2026-01-18' })]] });
  await expect(page.getByRole('button', { name: 'Agregar material' })).toBeEnabled();
  phone.isOffline = true;
  await page.getByRole('button', { name: 'Agregar material' }).click();
  const material = panel(page).getByLabel('Material', { exact: true });
  await material.selectOption('Varilla 3/8, pza');
  await expect(panel(page).getByText('Último precio de Materiales del Centro: $95.00, del 18 ene 2026.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  // What this phone downloaded before the day came with it.
  await material.selectOption('Cemento gris, bulto');
  await expect(panel(page).getByText('Último precio de Materiales del Centro: $185.00.')).toBeVisible();
});

test('the form follows the design and nothing covers or overflows with long names', async ({ page, isMobile }) => {
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1280, height: 900 });
  const long = 'Impermeabilizante acrílico reforzado con fibras para azoteas, cubeta de 19 litros SUPERCALIFRAGILISTICOEXPIALIDOSO';
  await open(page, `/pedidos/nuevo?obra=${garcia.id}&proveedor=${uuid(5, 1)}&producto=${uuid(6, 4)}`, { extra: [['product', product(4, long, 'cubeta', 1_234_567_00)]] });
  await page.getByLabel('Cantidad, cubeta').fill('1000');
  const [supplier, place, date, quantity, price] = await Promise.all(['Proveedor', 'Para', 'Se necesita', 'Cantidad, cubeta', 'Precio'].map((label) => box(page.getByLabel(label, { exact: true }))));
  expect(date!.y).toBe(place!.y);
  expect(date!.x + date!.width).toBeLessThanOrEqual((await box(page.getByRole('region', { name: 'Datos' }))).x + (await box(page.getByRole('region', { name: 'Datos' }))).width);
  expect(price!.y).toBe(quantity!.y);
  const create = await box(page.getByRole('button', { name: 'Crear pedido' }));
  if (isMobile) {
    expect(place!.y).toBeGreaterThan(supplier!.y + supplier!.height);
    await expect(page.getByRole('region', { name: 'Acción principal' }).getByRole('button', { name: 'Crear pedido' })).toBeInViewport();
    await expect(page.getByRole('button', { name: 'Guardar borrador' })).toBeVisible();
  } else {
    expect(place!.y).toBe(supplier!.y);
    const title = await box(page.getByRole('heading', { level: 1, name: 'Nuevo pedido' }));
    expect(Math.abs(create.y - title.y)).toBeLessThan(title.height);
    expect((await box(page.getByRole('region', { name: 'Total' }))).x).toBeGreaterThan((await box(page.getByRole('region', { name: 'Datos' }))).x + 600);
  }
  expect(await broken(page)).toEqual([]);
  expect(await violations(page)).toEqual([]);
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/form-${isMobile ? 'phone' : 'desktop'}.png`, fullPage: !isMobile });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.screenshot({ path: `${process.env.SHOTS}/end-${isMobile ? 'phone' : 'desktop'}.png` });
    await page.getByRole('button', { name: 'Agregar material' }).click();
    await page.screenshot({ path: `${process.env.SHOTS}/panel-${isMobile ? 'phone' : 'desktop'}.png` });
  }
});
