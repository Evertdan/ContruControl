import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const garcia = { id: '10000000-0000-4000-8000-000000000001', name: 'Familia García', contact_name: 'Juan García', phone: '7715550101', version: 1 };
const lopez = { ...garcia, id: '10000000-0000-4000-8000-000000000002', name: 'Familia López', contact_name: 'Eva López' };
const house = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa residencial' };
const wall = { concept_id: '20000000-0000-4000-8000-000000000001', name: 'Muro de block', category: 'Albañilería', unit: 'm²', cost_cents: 420_00, fixed_quantity: '0', per_m2: '2', per_level: '3' };

async function open(page: Page, path = '/cotizaciones/nueva') {
  const clients = [garcia];
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'manager', project_ids: [], limits: {} } } }));
  await page.route(/\/api\/clients(\?.*)?$/, (route) => {
    if (route.request().method() === 'POST') { clients.unshift(lopez); return route.fulfill({ status: 201, json: lopez }); }
    return route.fulfill({ json: { data: clients, next_cursor: null } });
  });
  await page.route(`**/api/clients/${garcia.id}`, (route) => route.fulfill({ json: garcia }));
  await page.route(/\/api\/quote-templates\?/, (route) => route.fulfill({ json: { data: [house], next_cursor: null } }));
  await page.route(`**/api/quote-templates/${house.id}`, (route) => route.fulfill({ json: { ...house, items: [wall] } }));
  await page.goto(path);
}
const press = (page: Page, name: string) => page.getByRole('button', { name }).filter({ visible: true }).click();
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

test('a new client is added without leaving the quote, and the draft is saved once', async ({ page, isMobile }) => {
  await open(page);
  const sent: { method: string; body: Record<string, unknown> }[] = [];
  await page.route(/\/api\/quotes(\/.*)?$/, (route) => {
    sent.push({ method: route.request().method(), body: route.request().postDataJSON() });
    if (sent.length === 1) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos de la cotización.', fields: { project_name: 'Escribe este dato.' } } } });
    return route.fulfill({ status: 201, json: { version: sent.length } });
  });
  await expect(page.getByRole('button', { name: /Familia García/ })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  if (isMobile) {
    await expect(page.locator('[aria-current=step]')).toHaveText('1. Cliente');
    await press(page, 'Continuar');
    await expect(page.getByText('Elige un cliente o agrégalo.')).toBeVisible();
  }
  await press(page, 'Agregar cliente nuevo');
  await page.getByLabel('Nombre o razón social').fill('Familia López');
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('button', { name: /Familia López/ })).toHaveAttribute('aria-pressed', 'true');
  if (isMobile) {
    await press(page, 'Continuar');
    await expect(page.locator('[aria-current=step]')).toHaveText('2. Obra');
    await expect(page.getByLabel('Busca un cliente')).toBeHidden();
  }
  await page.getByLabel('Tipo de obra').selectOption('Casa residencial');
  await page.getByRole('textbox', { name: 'Superficie' }).fill('1,200.5');
  await press(page, 'Sumar superficie');
  await press(page, 'Sumar niveles');
  if (isMobile) {
    const box = (name: string) => page.getByRole('button', { name }).filter({ visible: true }).boundingBox();
    expect((await box('Sumar superficie'))!.x).toBe((await box('Sumar niveles'))!.x);
    expect((await box('Continuar'))!.width).toBeGreaterThan(200);
  }
  expect(await violations(page)).toEqual([]);
  if (isMobile) await press(page, 'Continuar');
  await expect(page.getByRole('textbox', { name: 'Cantidad de Muro de block' })).toHaveValue('2427');
  expect(await violations(page)).toEqual([]);
  await press(page, 'Guardar borrador');
  if (isMobile) await press(page, 'Ver qué corregir');
  await expect(page.getByLabel('Nombre de la obra')).toHaveAccessibleDescription(/Escribe este dato/);
  await page.getByLabel('Nombre de la obra').fill('Casa López');
  if (isMobile) await press(page, 'Continuar');
  await press(page, 'Guardar borrador');
  await expect(page.getByText('Guardamos el borrador.')).toBeVisible();
  await press(page, 'Guardar borrador');
  await expect.poll(() => sent.map(({ method }) => method)).toEqual(['POST', 'POST', 'PATCH']);
  expect(sent[1]!.body).toMatchObject({ id: sent[0]!.body.id, client_id: lopez.id, project_name: 'Casa López', surface_m2: '1210.5', levels: 2, items: [{ concept_id: wall.concept_id, quantity: '2427', quantity_is_manual: false, unit_cost_cents: 420_00 }] });
  expect(sent[2]!.body).toMatchObject({ version: 2 });
});

test('from a client or a template, it arrives already chosen', async ({ page, isMobile }) => {
  await open(page, `/cotizaciones/nueva?cliente=${garcia.id}&plantilla=${house.id}`);
  if (isMobile) await expect(page.locator('[aria-current=step]')).toHaveText('2. Obra');
  await expect(page.getByLabel('Tipo de obra')).toHaveValue(house.id);
  await expect(page.getByText('Familia García').filter({ visible: true }).first()).toBeVisible();
  if (isMobile) await press(page, 'Anterior');
  await expect(page.getByRole('button', { name: /Familia García/ })).toHaveAttribute('aria-pressed', 'true');
});

test('a quantity written by hand stays when the surface changes', async ({ page, isMobile }) => {
  await open(page, `/cotizaciones/nueva?cliente=${garcia.id}&plantilla=${house.id}`);
  await page.getByRole('textbox', { name: 'Superficie' }).fill('100');
  if (isMobile) await press(page, 'Continuar');
  const quantity = page.getByRole('textbox', { name: 'Cantidad de Muro de block' });
  await expect(quantity).toHaveValue('203');
  await expect(page.getByText('$85,260.00').filter({ visible: true }).first()).toBeVisible();
  await quantity.fill('210');
  if (isMobile) await press(page, 'Anterior');
  await page.getByRole('textbox', { name: 'Superficie' }).fill('150');
  if (isMobile) await press(page, 'Continuar');
  await expect(quantity).toHaveValue('210');
  await expect(page.getByText('Cantidad escrita a mano')).toBeVisible();
});

test('it can be quoted without a template', async ({ page, isMobile }) => {
  await open(page, `/cotizaciones/nueva?cliente=${garcia.id}`);
  await expect(page.getByLabel('Tipo de obra')).toHaveValue('');
  if (isMobile) await press(page, 'Continuar');
  await expect(page.getByText('Aún no hay conceptos')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guardar borrador' }).filter({ visible: true })).toBeEnabled();
});

test('concepts are added from the catalog or written, and one can be removed', async ({ page, isMobile }) => {
  await open(page, `/cotizaciones/nueva?cliente=${garcia.id}`);
  const slab = { id: '20000000-0000-4000-8000-000000000002', name: 'Losa de concreto', category: 'Estructura', unit: 'm²', cost_cents: 1_150_00, version: 1 };
  const kept: Record<string, unknown>[] = [];
  let quote: { items: object[] } | undefined;
  await page.route(/\/api\/concepts(\?.*)?$/, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { data: [slab], next_cursor: null } });
    kept.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: kept[0] });
  });
  await page.route('**/api/quotes', (route) => { quote = route.request().postDataJSON(); return route.fulfill({ status: 201, json: { version: 1 } }); });
  if (isMobile) await press(page, 'Continuar');
  await press(page, 'Desde el catálogo');
  await page.getByRole('dialog').getByRole('button', { name: 'Losa de concreto' }).click();
  for (const [name, isKept] of [['Enjarre en muros', true], ['Limpieza', false]] as const) {
    await press(page, 'Concepto nuevo');
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: 'Agregar', exact: true }).click();
    await expect(sheet.getByLabel('Costo unitario')).toHaveAccessibleDescription(/Escribe el costo/);
    expect(await violations(page)).toEqual([]);
    await sheet.getByRole('textbox', { name: 'Concepto' }).fill(name);
    await sheet.getByLabel('Partida').fill('Acabados');
    await sheet.getByLabel('Cantidad').fill('180');
    await sheet.getByLabel('Unidad').fill('m²');
    await sheet.getByLabel('Costo unitario').fill('130');
    await sheet.getByLabel('Guardar en mi catálogo').setChecked(isKept);
    await sheet.getByRole('button', { name: 'Agregar', exact: true }).click();
    await expect(sheet).toBeHidden();
  }
  await press(page, 'Quitar Losa de concreto');
  await press(page, 'Guardar borrador');
  await expect(page.getByText('Guardamos el borrador.')).toBeVisible();
  expect(kept).toEqual([{ id: expect.any(String), name: 'Enjarre en muros', category: 'Acabados', unit: 'm²', cost_cents: 130_00 }]);
  expect(quote!.items).toEqual([
    { id: expect.any(String), concept_id: kept[0]!.id, name: 'Enjarre en muros', category: 'Acabados', unit: 'm²', quantity: '180', quantity_is_manual: true, unit_cost_cents: 130_00 },
    { id: expect.any(String), concept_id: null, name: 'Limpieza', category: 'Acabados', unit: 'm²', quantity: '180', quantity_is_manual: true, unit_cost_cents: 130_00 },
  ]);
});
