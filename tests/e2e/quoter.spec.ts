import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import type * as Records from '@/lib/offline/records';
import type * as Store from '@/lib/offline/store';
import { loadOffline } from './offline';
import { answer, builder, housing } from './tax-kind';

declare const offline: typeof Records & typeof Store;

const garcia = { id: '10000000-0000-4000-8000-000000000001', name: 'Familia García', contact_name: 'Juan García', phone: '7715550101', version: 1 };
const lopez = { ...garcia, id: '10000000-0000-4000-8000-000000000002', name: 'Familia López', contact_name: 'Eva López' };
const house = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa residencial' };
const wall = { concept_id: '20000000-0000-4000-8000-000000000001', name: 'Muro de block', category: 'Albañilería', unit: 'm²', cost_cents: 420_00, fixed_quantity: '0', per_m2: '2', per_level: '3' };

async function open(page: Page, path = '/cotizaciones/nueva') {
  const clients = [garcia];
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'manager', project_ids: [], limits: {} } } }));
  await page.route(/\/api\/clients(\?.*)?$/, (route) => {
    if (route.request().method() === 'POST') { clients.unshift(lopez); return route.fulfill({ status: 201, json: lopez }); }
    return route.fulfill({ json: { data: clients, next_cursor: null } });
  });
  await page.route(`**/api/clients/${garcia.id}`, (route) => route.fulfill({ json: garcia }));
  await page.route(/\/api\/quote-templates\?/, (route) => route.fulfill({ json: { data: [house], next_cursor: null } }));
  await page.route(`**/api/quote-templates/${house.id}`, (route) => route.fulfill({ json: { ...house, items: [wall] } }));
  await page.route('**/api/settings/organization', (route) => route.fulfill({ json: { tax_rate: '0.16', quote_validity_days: 30 } }));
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
    return route.fulfill({ status: 201, json: { version: sent.length, total_cents: 145_000_00 } });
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
  if (isMobile) await press(page, 'Continuar');
  await page.getByLabel('Utilidad sobre costo %').fill('25');
  await press(page, 'Guardar borrador');
  if (isMobile) await press(page, 'Ver qué corregir');
  await expect(page.getByLabel('Nombre de la obra')).toHaveAccessibleDescription(/Escribe este dato/);
  await page.getByLabel('Nombre de la obra').fill('Casa López');
  await page.getByLabel('Ubicación').fill('Pachuca, Hidalgo');
  for (let left = isMobile ? 2 : 0; left > 0; left--) await press(page, 'Continuar');
  await press(page, 'Guardar borrador');
  await expect(page.getByText('Guardamos el borrador')).toBeVisible();
  await press(page, 'Guardar borrador');
  await expect.poll(() => sent.map(({ method }) => method)).toEqual(['POST', 'POST', 'PATCH']);
  expect(sent[1]!.body).toMatchObject({ id: sent[0]!.body.id, client_id: lopez.id, project_name: 'Casa López', location: 'Pachuca, Hidalgo', surface_m2: '1210.5', levels: 2, items: [{ concept_id: wall.concept_id, quantity: '2427', quantity_is_manual: false, unit_cost_cents: 420_00 }] });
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
  await expect(page.getByText(/· 100 m² · 1 nivel$/)).toBeVisible();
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
  if (isMobile) await press(page, 'Continuar');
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
  await page.route('**/api/quotes', (route) => { quote = route.request().postDataJSON(); return route.fulfill({ status: 201, json: { version: 1, total_cents: 0 } }); });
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
  if (isMobile) await press(page, 'Continuar');
  await press(page, 'Guardar borrador');
  await expect(page.getByText('Guardamos el borrador')).toBeVisible();
  expect(kept).toEqual([{ id: expect.any(String), name: 'Enjarre en muros', category: 'Acabados', unit: 'm²', cost_cents: 130_00 }]);
  expect(quote!.items).toEqual([
    { id: expect.any(String), concept_id: kept[0]!.id, name: 'Enjarre en muros', category: 'Acabados', unit: 'm²', quantity: '180', quantity_is_manual: true, unit_cost_cents: 130_00 },
    { id: expect.any(String), concept_id: null, name: 'Limpieza', category: 'Acabados', unit: 'm²', quantity: '180', quantity_is_manual: true, unit_cost_cents: 130_00 },
  ]);
});

test('the profit, the margin and the price of the guide, and its conditions are saved', async ({ page, isMobile }) => {
  await open(page, `/cotizaciones/nueva?cliente=${garcia.id}`);
  let quote: object | undefined;
  await page.route('**/api/quotes', (route) => { quote = route.request().postDataJSON(); return route.fulfill({ status: 201, json: { version: 1, total_cents: 616_250_00 } }); });
  await page.getByLabel('Nombre de la obra').fill('Casa García');
  if (isMobile) await press(page, 'Continuar');
  await press(page, 'Concepto nuevo');
  const sheet = page.getByRole('dialog');
  for (const [label, value] of [['Partida', 'General'], ['Unidad', 'lote'], ['Costo unitario', '425,000']] as const) await sheet.getByLabel(label).fill(value);
  await sheet.getByRole('textbox', { name: 'Concepto' }).fill('Obra completa');
  await sheet.getByLabel('Guardar en mi catálogo').uncheck();
  await sheet.getByRole('button', { name: 'Agregar', exact: true }).click();
  if (isMobile) await press(page, 'Continuar');
  await expect(page.getByText('Escribe tu utilidad')).toBeVisible();
  await page.getByLabel('Utilidad sobre costo %').fill('25');
  const amounts = page.getByRole('region', { name: 'Utilidad', exact: true }).locator('dd');
  await expect(amounts).toHaveText(['$425,000.00', '$106,250.00', '20 %', '$531,250.00', '$85,000.00', '$616,250.00']);
  if (!isMobile) { // the price stays beside what changes it
    const [concepts, price] = [(await page.getByRole('region', { name: 'Conceptos', exact: true }).boundingBox())!, (await page.getByRole('region', { name: 'Precio para el cliente' }).boundingBox())!];
    expect(price.x).toBeGreaterThanOrEqual(concepts.x + concepts.width);
    expect(price.y).toBeLessThan(concepts.y);
  }
  await page.getByLabel('Utilidad sobre costo %').fill('25,0');
  await expect(page.getByLabel('Ajustar la utilidad')).toHaveValue('25');
  await page.getByLabel('Forma de pago').fill('Quincenal');
  await page.getByLabel('Anticipo %').fill('50');
  await expect(page.getByLabel('Vigencia en días')).toHaveValue('30');
  await page.getByLabel('Notas para el cliente').fill('No incluye mobiliario');
  expect(await violations(page)).toEqual([]);
  await press(page, 'Guardar borrador');
  await expect(page.getByText('Total para el cliente: $616,250.00')).toBeVisible();
  expect(quote).toMatchObject({ tax_kind: 'general', markup_rate: '0.25', advance_rate: '0.5', payment_terms: 'Quincenal', validity_days: 30, notes: 'No incluye mobiliario' });
});

test('it is quoted without a signal with what the phone downloaded', async ({ page, isMobile }) => {
  await open(page);
  let isOffline = false;
  const down = (path: string | RegExp) => page.route(path, (route) => (isOffline ? route.abort() : route.fallback()));
  for (const path of [/\/api\/clients/, /\/api\/quote-templates/, /\/api\/concepts/, '**/api/settings/organization', '**/api/me', '**/api/sync/push']) await down(path);
  const records = [['company', { id: 'a', tax_rate: '0.16' }], ['client', { ...garcia, archived_at: null }], ['client', { ...lopez, archived_at: '2026-01-01T00:00:00Z' }], ['quote_template', { ...house, archived_at: null, items: [wall] }]] as const;
  await page.route('**/api/sync/pull**', (route) => (isOffline ? route.abort() : route.fulfill({ json: { changes: records.map(([type, record]) => ({ type, id: record.id, operation: 'upsert', record })), next_cursor: 'c1', has_more: false, project_ids: [], is_first: true } })));
  await page.reload();
  await loadOffline(page);
  // The answer arrived is not enough: it must be saved in the phone.
  await expect.poll(() => page.evaluate(async () => {
    const store = await offline.LocalStore.open({ userId: 'luis', organizationId: 'a' });
    try { return (await offline.listRecords(store, 'client')).length; } finally { store.close(); }
  })).toBe(2);
  isOffline = true;
  await expect(async () => {
    await page.reload();
    await expect(page.getByRole('button', { name: /Familia García/ })).toBeVisible({ timeout: 3000 });
  }).toPass();
  await expect(page.getByRole('button', { name: /Familia López/ })).toHaveCount(0);
  await page.getByLabel('Busca un cliente').fill('garcia');
  await page.getByRole('button', { name: /Familia García/ }).click();
  if (isMobile) await press(page, 'Continuar');
  await page.getByRole('textbox', { name: 'Superficie' }).fill('100');
  await page.getByLabel('Tipo de obra').selectOption('Casa residencial');
  if (isMobile) await press(page, 'Continuar');
  await expect(page.getByRole('textbox', { name: 'Cantidad de Muro de block' })).toHaveValue('203');
  if (isMobile) await press(page, 'Continuar');
  await page.getByLabel('Utilidad sobre costo %').fill('25');
  await expect(page.getByText('IVA 16 %')).toBeVisible();
});

test('two «sí» propose an exempt quote, with the VAT of its materials in the cost', async ({ page, isMobile }) => {
  await open(page, `/cotizaciones/nueva?cliente=${garcia.id}`);
  const sent: object[] = [];
  await page.route(/\/api\/quotes(\/.*)?$/, (route) => {
    sent.push(route.request().postDataJSON());
    if (sent.length === 1) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos de la cotización.', fields: { material_share: 'Escribe qué parte del costo es material, de 0 a 100 %.' } } } });
    return route.fulfill({ status: 201, json: { version: 1, total_cents: 582_250_00 } });
  });
  const kind = page.getByRole('group', { name: 'Tipo de IVA' });
  await expect(kind.getByRole('radio', { name: 'General' })).toBeChecked();
  await expect(page.getByLabel('Parte del costo que es material %')).toHaveCount(0);
  await page.getByLabel('Nombre de la obra').fill('Casa García');
  await answer(page, housing, 'Sí');
  await expect(kind.getByRole('radio', { name: 'General' })).toBeChecked();
  await answer(page, builder, 'Sí');
  await expect(kind.getByRole('radio', { name: 'Exenta' })).toBeChecked();
  await expect(page.getByText('Recomendamos adjuntar la licencia de construcción al expediente de la obra.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  if (isMobile) await press(page, 'Continuar');
  await press(page, 'Concepto nuevo');
  const sheet = page.getByRole('dialog');
  for (const [label, value] of [['Partida', 'General'], ['Unidad', 'lote'], ['Costo unitario', '425,000']] as const) await sheet.getByLabel(label).fill(value);
  await sheet.getByRole('textbox', { name: 'Concepto' }).fill('Obra completa');
  await sheet.getByLabel('Guardar en mi catálogo').uncheck();
  await sheet.getByRole('button', { name: 'Agregar', exact: true }).click();
  if (isMobile) await press(page, 'Continuar');
  await page.getByLabel('Utilidad sobre costo %').fill('25');
  await expect(page.getByText('Revisa la parte del costo que es material')).toBeVisible();
  await press(page, 'Guardar borrador');
  if (isMobile) await press(page, 'Ver qué corregir');
  const share = page.getByLabel('Parte del costo que es material %');
  await expect(share).toHaveAccessibleDescription(/Escribe qué parte del costo es material, de 0 a 100 %/);
  await share.fill('60');
  for (let left = isMobile ? 2 : 0; left > 0; left--) await press(page, 'Continuar');
  const amounts = page.getByRole('region', { name: 'Utilidad', exact: true });
  await expect(amounts.locator('dd')).toHaveText(['$465,800.00', '$40,800.00', '$116,450.00', '20 %', '$582,250.00', '$0.00', '$582,250.00']);
  await expect(amounts.getByText('Exento de IVA', { exact: true })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await press(page, 'Guardar borrador');
  await expect(page.getByText('Total para el cliente: $582,250.00')).toBeVisible();
  expect([sent[0], sent[1]]).toMatchObject([{ tax_kind: 'exempt', material_share: null }, { tax_kind: 'exempt', material_share: '0.6' }]);
  expect(JSON.stringify(sent)).not.toMatch(/is_housing|builds_it_all|by_hand/);
});

test('a kind chosen by hand stays, and the answers only propose', async ({ page }) => {
  await open(page, `/cotizaciones/nueva?cliente=${garcia.id}`);
  const kind = page.getByRole('group', { name: 'Tipo de IVA' });
  await kind.getByText('General', { exact: true }).click();
  await answer(page, housing, 'Sí');
  await answer(page, builder, 'Sí');
  await expect(kind.getByRole('radio', { name: 'General' })).toBeChecked();
  await expect(kind).toContainText('Por tus respuestas, proponemos «Exenta».');
  await kind.getByText('Exenta', { exact: true }).click();
  await answer(page, housing, 'No');
  await expect(kind.getByRole('radio', { name: 'Exenta' })).toBeChecked();
  await expect(kind).toContainText('Por tus respuestas, proponemos «General».');
});

test('a quote kept on the phone before the kinds of VAT still opens', async ({ page, isMobile }) => {
  await open(page);
  await expect(page.getByRole('button', { name: /Familia García/ })).toBeVisible();
  await loadOffline(page);
  await page.evaluate(async () => {
    const store = await offline.LocalStore.open({ userId: 'luis', organizationId: 'a' });
    const draft = { id: '40000000-0000-4000-8000-000000000001', project_name: 'Casa vieja', location: '', surface_m2: '', levels: '1', lines: [], markup: '25', advance: '', payment_terms: '', validity_days: '30', notes: '', client: { id: '10000000-0000-4000-8000-000000000001', name: 'Familia García' } };
    try { await store.write(['drafts'], async (stores) => void stores('drafts').put({ id: 'quote:new', content: { draft, taxRate: '0.16' } })); } finally { store.close(); }
  });
  await page.reload();
  await press(page, 'Seguir con esos cambios');
  await expect(page.getByLabel('Nombre de la obra')).toHaveValue('Casa vieja');
  await expect(page.getByRole('group', { name: 'Tipo de IVA' }).getByRole('radio', { name: 'General' })).toBeChecked();
  for (let left = isMobile ? 2 : 0; left > 0; left--) await press(page, 'Continuar');
  await expect(page.getByText('IVA 16 %')).toBeVisible();
});
