import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const items = [{ description: 'Mano de obra', unit: 'jornal', quantity: '2', unit_cost_cents: 400_00 }, { description: 'Block', unit: 'pza', quantity: '150', unit_cost_cents: 12_00 }, { description: 'Cemento', unit: 'bulto', quantity: '8', unit_cost_cents: 180_00 }, { description: 'Flete', unit: 'viaje', quantity: '1', unit_cost_cents: 200_00 }];
const grill = { id: 's1', version: 2, name: 'Parrilla de block', description: null, price_cents: 5_000_00, cost_cents: 4_240_00, target_margin: '0.25', quote_id: null, items };
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, path: string, role = 'admin') {
  const server = { sent: [] as { method: string; path: string; body: Record<string, unknown> | null }[] };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route(/\/api\/simulations/, (route) => {
    const [request, { pathname, search }] = [route.request(), new URL(route.request().url())];
    if (request.method() !== 'GET') {
      server.sent.push({ method: request.method(), path: pathname + search, body: request.postDataJSON() });
      return request.method() === 'DELETE' ? route.fulfill({ status: 204 }) : route.fulfill({ status: 201, json: grill });
    }
    if (pathname !== '/api/simulations') return route.fulfill({ json: { ...grill, result: { reaches_target: false } } });
    return route.fulfill({ json: { data: [{ ...grill, margin_bp: 1520 }, { ...grill, id: 's2', name: 'Losa de concreto', price_cents: 12_500_00, cost_cents: 9_375_00, margin_bp: 2500 }], next_cursor: null } });
  });
  await page.goto(path);
  return server;
}

test('the list says which prices reach their goal', async ({ page }) => {
  await open(page, '/simulador');
  const list = page.getByRole('list', { name: 'Simulaciones' });
  await expect(list.getByRole('listitem').filter({ hasText: 'Parrilla' })).toContainText('Abajo de 25 %');
  await expect(list.getByRole('listitem').filter({ hasText: 'Losa' })).toContainText('En meta');
  await expect(list.getByText('15.2 %')).toBeVisible();
  await expect(list.locator('.cc-amount')).toHaveCount(0);
  await expect(list.getByRole('listitem').first().locator('.cc-thumb')).toBeVisible();
  expect((await list.getByText('25.0 %').boundingBox())!.height).toBeLessThan(32);
  expect(await violations(page)).toEqual([]);
});

test('a price of $5,000 that costs $4,240 leaves 15.2 %, and asks for $5,653.34 to reach 25 %', async ({ page }) => {
  const server = await open(page, '/simulador/s1');
  const result = page.getByRole('region', { name: 'Tu margen sobre venta' });
  await expect(result.getByText('15.2 %')).toBeVisible();
  await expect(result.getByText('$760.00')).toBeVisible();
  await expect(result.getByText('Para ganar 25 % vende en $5,653.34 o baja tu costo a $3,750.00.')).toBeVisible();
  await expect(result.getByText('Buen margen', { exact: true })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('Precio de venta').fill('5,653.34');
  await expect(result.getByText('Alcanzas el margen que buscas.')).toBeVisible();
  await page.getByLabel('Precio de venta').fill('4,700');
  await expect(result.getByText('Margen muy bajo', { exact: true })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('Precio de venta').fill('');
  await expect(result).toHaveCount(0);
  await page.getByLabel('Precio de venta').fill('4000');
  await expect(result.getByText('Pierdes').first()).toBeVisible();
  await page.getByLabel('Precio de venta').fill('5700');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await page.getByRole('dialog', { name: 'Guardar simulación' }).getByRole('button', { name: 'Guardar' }).click();
  await expect.poll(() => server.sent[0]).toEqual({ method: 'PATCH', path: '/api/simulations/s1', body: { name: 'Parrilla de block', description: '', price_cents: 5_700_00, target_margin: '0.25', items, version: 2 } });
});

test('a new one is written cost by cost, and says what is missing', async ({ page }) => {
  const server = await open(page, '/simulador/nueva');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Escribe el precio de venta.')).toBeVisible();
  await page.getByLabel('Precio de venta').fill('1,000');
  await page.getByRole('button', { name: 'Agregar costo' }).click();
  const sheet = page.getByRole('dialog', { name: 'Agregar costo' });
  await sheet.getByRole('button', { name: 'Agregar' }).click();
  await expect(sheet.getByText('Escribe el concepto.')).toBeVisible();
  await sheet.getByLabel('Concepto').fill('Flete');
  await sheet.getByLabel('Unidad', { exact: true }).selectOption('Otra…');
  await sheet.getByRole('button', { name: 'Agregar' }).click();
  await expect(sheet.getByText('Escribe la unidad.')).toBeVisible();
  await sheet.getByLabel('Otra unidad').fill('tramo');
  await sheet.getByLabel('Unidad', { exact: true }).selectOption('viaje');
  await sheet.getByLabel('Cantidad').fill('2');
  await sheet.getByLabel('Costo unitario').fill('250');
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Agregar' }).click();
  await expect(page.getByText('50.0 %')).toBeVisible();
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  const save = page.getByRole('dialog', { name: 'Guardar simulación' });
  await save.getByLabel('Nombre').fill('Un flete');
  await save.getByRole('button', { name: 'Guardar' }).click();
  await expect(page).toHaveURL(/\/simulador\/[0-9a-f-]{36}$/);
  expect(server.sent[0]!.body).toEqual({ id: expect.any(String), name: 'Un flete', description: '', price_cents: 1_000_00, target_margin: '0.25', items: [{ description: 'Flete', unit: 'viaje', quantity: '2', unit_cost_cents: 250_00 }] });
});

test('it is deleted after asking, and only the office uses it', async ({ page }) => {
  const server = await open(page, '/simulador/s1');
  await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
  await page.getByRole('dialog', { name: 'Eliminar simulación' }).getByRole('button', { name: 'Eliminar' }).click();
  await expect(page).toHaveURL(/\/simulador$/);
  expect(server.sent).toEqual([{ method: 'DELETE', path: '/api/simulations/s1?version=2', body: null }]);
  await open(page, '/simulador', 'accountant');
  await expect(page.getByText('No tienes acceso a esta sección')).toBeVisible();
});

test('its actions are beside the title of a desktop and below on a phone, where the margin comes first', async ({ page, isMobile }) => {
  await open(page, '/simulador/s1');
  const result = page.getByRole('region', { name: 'Tu margen sobre venta' });
  await expect(result).toBeVisible();
  const [top, price] = [(await result.boundingBox())!, (await page.getByLabel('Precio de venta').boundingBox())!];
  if (isMobile) expect(top.y).toBeLessThan(price.y);
  else expect(top.x).toBeGreaterThan(price.x);
  const actions = page.locator(isMobile ? '.cc-footer' : '.cc-shell__title');
  for (const name of ['Guardar', isMobile ? 'Cotizar' : 'Convertir en cotización']) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(1);
    await expect(actions.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('link', { name: 'Comparar' })).toHaveCount(isMobile ? 0 : 1);
});

test('«2,5» is two and a half, and a cost that cannot be read is not saved as zero', async ({ page }) => {
  const server = await open(page, '/simulador/s1');
  const labor = page.getByRole('group', { name: 'Mano de obra' });
  await labor.getByLabel('Cantidad, jornal').fill('2,5');
  await expect(labor.getByText('$1,000.00')).toBeVisible();
  for (const wrong of ['', 'abc', '1,2']) {
    await labor.getByLabel('Costo').fill(wrong);
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(labor.getByText('Escribe el costo.')).toBeVisible();
    await expect(page.getByText('Escribe cada costo con números.')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Guardar simulación' })).toHaveCount(0);
  }
  expect(await violations(page)).toEqual([]);
  await labor.getByLabel('Costo').fill('0');
  await expect(labor.getByText('Escribe el costo.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await page.getByRole('dialog', { name: 'Guardar simulación' }).getByRole('button', { name: 'Guardar' }).click();
  await expect.poll(() => server.sent[0]?.body?.items).toEqual([{ ...items[0], quantity: '2.5', unit_cost_cents: 0 }, ...items.slice(1)]);
});

test('while a cost, a quantity or the target cannot be read, no margin is shown and it says what is missing', async ({ page }) => {
  await open(page, '/simulador/s1');
  const result = page.getByRole('region', { name: 'Tu margen sobre venta' });
  const labor = page.getByRole('group', { name: 'Mano de obra' });
  const gone = async (missing: string) => {
    await expect(page.getByText(missing)).toBeVisible();
    await expect(result).toHaveCount(0);
    await expect(page.getByText(/31\.2 %|En meta|Alcanzas|Para ganar/)).toHaveCount(0);
  };
  await expect(result).toBeVisible();
  for (const wrong of ['', 'abc']) {
    await labor.getByLabel('Costo').fill(wrong);
    await gone('Escribe cada costo con números.');
    await expect(labor.getByText('—')).toBeVisible();
  }
  await labor.getByLabel('Costo').fill('0');
  await expect(result.getByText('31.2 %')).toBeVisible();
  await labor.getByLabel('Cantidad, jornal').fill('');
  await gone('Escribe la cantidad de cada costo.');
  await labor.getByLabel('Cantidad, jornal').fill('2');
  await page.getByLabel('Margen que buscas, %').fill('');
  await gone('Escribe un margen menor a 100 %.');
});

test('the result is dark, and each cost shows its amount beside what was written', async ({ page, isMobile }) => {
  await open(page, '/simulador/s1');
  await expect(page.locator('.cc-hero').getByText('15.2 %')).toBeVisible();
  const labor = page.getByRole('group', { name: 'Mano de obra' });
  const [quantity, cost] = [(await labor.getByLabel('Cantidad, jornal').boundingBox())!, (await labor.getByLabel('Costo').boundingBox())!];
  expect(Math.abs(quantity.y - cost.y)).toBeLessThan(2);
  await expect(labor.getByText('Importe', { exact: true })).toBeVisible({ visible: isMobile });
  await expect(page.getByText('Concepto', { exact: true })).toBeVisible({ visible: !isMobile });
  await labor.getByRole('button', { name: 'Quitar Mano de obra' }).click();
  await expect(labor).toHaveCount(0);
});
