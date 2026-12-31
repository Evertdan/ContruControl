import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { answer, housing } from './tax-kind';

const sent = { id: '40000000-0000-4000-8000-000000000001', folio: 'COT-2026-0025', client_name: 'Familia García', project_name: 'Casa residencial', status: 'sent', issued_on: '2026-01-27', total_cents: 616_250_00 };
const draft = { ...sent, id: '40000000-0000-4000-8000-000000000002', folio: null, client_name: null, project_name: 'Barda', status: 'draft', issued_on: null, total_cents: 48_720_00 };
const totals = { waiting: { count: 1, total_cents: 616_250_00 }, accepted_this_month: { count: 0, total_cents: 0 }, draft: { count: 1, total_cents: 48_720_00 } };

async function open(page: Page, role: string, answer: (query: URLSearchParams) => object[]) {
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route(/\/api\/quotes\?/, (route) => route.fulfill({ json: { data: answer(new URL(route.request().url()).searchParams), next_cursor: null, totals } }));
  await page.goto('/cotizaciones');
}
const seen = (page: Page, text: string) => page.getByText(text).filter({ visible: true }).first();
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

test('the quotes are found by state and by text, with what waits for an answer', async ({ page }) => {
  await open(page, 'manager', (query) => [sent, draft].filter((one) => (!query.get('status') || one.status === query.get('status')) && one.project_name.includes(query.get('q') ?? '')));
  await expect(seen(page, 'COT-2026-0025')).toBeVisible();
  await expect(seen(page, 'Sin folio')).toBeVisible();
  await expect(page.getByText('Esperan respuesta')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Borrador' }).click();
  await expect(seen(page, 'Sin folio')).toBeVisible();
  await expect(page.getByText('COT-2026-0025')).toHaveCount(0);
  await page.getByLabel('Buscar por folio, cliente u obra').fill('Casa');
  await expect(page.getByText('Ninguna cotización coincide')).toBeVisible();
});

test('without quotes it invites to make one, and who cannot quote only reads', async ({ page }) => {
  await open(page, 'accountant', () => []);
  await expect(page.getByText('Aún no tienes cotizaciones')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nueva cotización' })).toHaveCount(0);
});

const quote = {
  id: draft.id, version: 3, can_update: true, status: 'draft', folio: null, expires_on: null, client_id: null as string | null, project_name: 'Casa residencial', surface_m2: '120', levels: 2, validity_days: 30, payment_terms: null, advance_rate: '0', markup_rate: '0.25', notes: null,
  tax_rate: '0.16', margin_bp: 2000, cost_cents: 425_000_00, profit_cents: 106_250_00, rounding_cents: 0, subtotal_cents: 531_250_00, tax_cents: 85_000_00, total_cents: 616_250_00,
  items: [{ id: 'one', concept_id: null, name: 'Muro de block', category: null, unit: 'm²', quantity: '240', quantity_is_manual: false, unit_cost_cents: 420_00, total_cents: 126_000_00 }],
};
const garcia = { id: '10000000-0000-4000-8000-000000000001', name: 'Familia García', contact_name: 'Juan García', phone: '7715550101' };
const lopez = { ...garcia, id: '10000000-0000-4000-8000-000000000002', name: 'Familia López' };

async function openQuote(page: Page, state: string, role = 'manager') {
  await open(page, role, () => [{ ...draft, status: state }]);
  await page.route(/\/api\/clients\?/, (route) => route.fulfill({ json: { data: [garcia, lopez], next_cursor: null } }));
  await page.route(`**/api/clients/${garcia.id}`, (route) => route.fulfill({ json: garcia }));
  await page.route(/\/api\/quote-templates\?/, (route) => route.fulfill({ json: { data: [], next_cursor: null } }));
  await page.route(`**/api/quotes/${quote.id}`, (route) => route.fulfill({ json: { ...quote, status: state, client_id: garcia.id } }));
  await page.goto(`/cotizaciones/${quote.id}`);
}

test('an exempt quote says so, and its cost tells the VAT of the materials', async ({ page }) => {
  await openQuote(page, 'draft');
  await page.route(`**/api/quotes/${quote.id}`, (route) => route.fulfill({ json: { ...quote, client_id: garcia.id, tax_kind: 'exempt', tax_rate: '0', material_tax_cents: 40_800_00, cost_cents: 465_800_00, profit_cents: 116_450_00, tax_cents: 0, subtotal_cents: 582_250_00, total_cents: 582_250_00 } }));
  await page.reload();
  await expect(page.getByRole('region', { name: 'Total, exento de IVA' })).toContainText('$582,250.00');
  for (const text of ['Exento de IVA', 'Incluye IVA de los materiales', '$40,800.00', '$465,800.00', 'Recomendamos adjuntar la licencia de construcción al expediente de la obra.']) await expect(page.getByText(text, { exact: true })).toBeVisible();
});

test('an exempt draft opens with its kind and its rate, and the answers do not change it', async ({ page, isMobile }) => {
  await openQuote(page, 'draft');
  const items = [{ ...quote.items[0]!, quantity: '1', unit_cost_cents: 425_000_00 }];
  await page.route(`**/api/quotes/${quote.id}`, (route) => route.fulfill({ json: { ...quote, items, client_id: garcia.id, tax_kind: 'exempt', material_share: '0.6', material_tax_rate: '0.16', tax_rate: '0' } }));
  await page.goto(`/cotizaciones/${quote.id}/editar`);
  const kind = page.getByRole('group', { name: 'Tipo de IVA' });
  await expect(kind.getByRole('radio', { name: 'Exenta' })).toBeChecked();
  await expect(page.getByLabel('Parte del costo que es material %')).toHaveValue('60');
  await answer(page, housing, 'No');
  await expect(kind.getByRole('radio', { name: 'Exenta' })).toBeChecked();
  for (let left = isMobile ? 2 : 0; left > 0; left--) await page.getByRole('button', { name: 'Continuar' }).click();
  const amounts = page.getByRole('region', { name: 'Utilidad', exact: true }).locator('dd');
  await expect(amounts).toHaveText(['$465,800.00', '$40,800.00', '$116,450.00', '20 %', '$582,250.00', '$0.00', '$582,250.00']);
});

test('a sent quote is copied for another client, and the copy opens to edit it', async ({ page }) => {
  await openQuote(page, 'sent');
  await expect(page.getByText('$616,250.00')).toBeVisible();
  await expect(page.getByText('20 %')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Editar borrador' })).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  const sentCopies: { id: string; client_id: string }[] = [];
  await page.route(`**/api/quotes/${quote.id}/duplicate`, (route) => { sentCopies.push(route.request().postDataJSON()); return sentCopies.length === 1 ? route.abort() : route.fulfill({ status: 201, json: quote }); });
  await page.getByRole('button', { name: 'Duplicar' }).click();
  await expect(page.getByLabel('Cliente', { exact: true })).toHaveValue(garcia.id);
  await page.getByLabel('Cliente', { exact: true }).selectOption('Familia López');
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Crear borrador' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Crear borrador' }).click();
  await expect(page).toHaveURL(new RegExp(`/cotizaciones/${sentCopies[0]!.id}/editar$`));
  expect(sentCopies[1]).toEqual({ id: sentCopies[0]!.id, client_id: lopez.id });
});

test('a draft is edited with its version, and a sent one is not', async ({ page, isMobile }) => {
  await openQuote(page, 'draft');
  const bodies: object[] = [];
  await page.route(`**/api/quotes/${quote.id}`, (route) => {
    if (route.request().method() === 'PATCH') bodies.push(route.request().postDataJSON());
    return route.fulfill({ json: { ...quote, client_id: garcia.id, version: 3 + bodies.length } });
  });
  await page.getByRole('link', { name: 'Editar borrador' }).click();
  const next = async (times: number) => { for (let left = isMobile ? times : 0; left > 0; left--) await page.getByRole('button', { name: 'Continuar' }).click(); };
  // It already has a client, so it opens in the next step.
  await expect(page.getByLabel('Nombre de la obra')).toHaveValue('Casa residencial');
  await page.getByLabel('Nombre de la obra').fill('Casa García');
  await next(2);
  await expect(page.getByLabel('Utilidad sobre costo %')).toHaveValue('25');
  await page.getByRole('button', { name: 'Guardar borrador' }).filter({ visible: true }).click();
  await expect(page.getByText('Guardamos el borrador')).toBeVisible();
  expect(bodies).toEqual([expect.objectContaining({ version: 3, project_name: 'Casa García', markup_rate: '0.25', client_id: garcia.id, items: [expect.objectContaining({ id: 'one', quantity: '240' })] })]);
  await openQuote(page, 'sent');
  await page.goto(`/cotizaciones/${quote.id}/editar`);
  await expect(page.getByText('Esta cotización ya no se puede editar')).toBeVisible();
});

test('what was not saved survives closing the app without a signal, and a conflict keeps both copies', async ({ page, isMobile }) => {
  await openQuote(page, 'draft');
  const sent: { method: string; body: { id?: string; version?: number; project_name: string } }[] = [];
  let isOffline = true;
  await page.route(/\/api\/quotes(\/[^/]*)?$/, (route) => {
    const method = route.request().method();
    if (method === 'GET') return route.fallback();
    if (isOffline) return route.abort();
    sent.push({ method, body: route.request().postDataJSON() });
    return method === 'PATCH' ? route.fulfill({ status: 409, json: { error: { code: 'VERSION_CONFLICT', message: 'Alguien cambió esta cotización.' } } }) : route.fulfill({ status: 201, json: { version: 1, total_cents: 616_250_00 } });
  });
  const next = async (times: number) => { for (let left = isMobile ? times : 0; left > 0; left--) await page.getByRole('button', { name: 'Continuar' }).click(); };
  const save = () => page.getByRole('button', { name: 'Guardar borrador' }).filter({ visible: true }).click();
  await page.goto(`/cotizaciones/${quote.id}/editar`);
  await page.getByLabel('Nombre de la obra').fill('Casa sin señal');
  await next(2);
  await save();
  await expect(page.getByText('Tus cambios siguen en este dispositivo')).toBeVisible();
  await page.goto('/cotizaciones');
  await page.goto(`/cotizaciones/${quote.id}/editar`);
  await expect(page.getByText(/Casa sin señal, para Familia García/)).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Seguir con esos cambios' }).click();
  isOffline = false;
  await next(2);
  await save();
  await page.getByRole('button', { name: 'Guardar la mía como copia' }).click();
  await expect(page.getByText('Guardamos el borrador')).toBeVisible();
  expect(sent.map(({ method, body }) => [method, body.version, body.project_name])).toEqual([['PATCH', 3, 'Casa sin señal'], ['POST', undefined, 'Casa sin señal (copia)']]);
  expect(sent[1]!.body.id).not.toBe(quote.id);
  // The server has it: there is nothing left to go on with.
  await page.reload();
  await expect(page.getByLabel('Nombre de la obra')).toHaveValue('Casa residencial');
});

test('an unsaved quote is found without a signal, counts before leaving, and is not lost if somebody sent the saved one', async ({ page, isMobile }) => {
  await openQuote(page, 'draft');
  const names: string[] = [];
  await page.route(/\/api\/quotes(\/[^/]*)?$/, (route) => {
    const method = route.request().method();
    if (method === 'GET') return route.fallback();
    names.push(`${method} ${route.request().postDataJSON().project_name}`);
    return method === 'PATCH' ? route.fulfill({ status: 409, json: { error: { code: 'INVALID_TRANSITION', message: 'Esta cotización ya no se puede editar. Duplícala para cambiarla.' } } }) : route.fulfill({ status: 201, json: { version: 1, total_cents: 616_250_00 } });
  });
  await page.goto(`/cotizaciones/${quote.id}/editar`);
  await page.getByLabel('Nombre de la obra').fill('Casa sin guardar');
  await expect(async () => {
    await page.goto('/pendientes');
    await expect(page.getByRole('heading', { name: 'Cotizaciones sin guardar' })).toBeVisible({ timeout: 15_000 });
  }).toPass();
  await expect(page.getByText('Todo está al día')).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  const link = page.getByRole('link', { name: 'Seguir: Casa sin guardar' });
  await expect(link).toHaveAttribute('href', `/cotizaciones/nueva?borrador=${quote.id}`);

  await page.goto('/ajustes');
  await page.getByRole('button', { name: 'Cerrar sesión' }).filter({ visible: true }).first().click();
  await expect(page.getByRole('dialog', { name: 'Cerrar sesión' })).toContainText('Tienes 1 registro sin guardar en el servidor.');
  await page.getByRole('link', { name: 'Ver pendientes' }).click();
  await link.click();
  await page.getByRole('button', { name: 'Seguir con esos cambios' }).click();
  for (let left = isMobile ? 2 : 0; left > 0; left--) await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('button', { name: 'Guardar borrador' }).filter({ visible: true }).click();
  await page.getByRole('button', { name: 'Guardar la mía como copia' }).click();
  await expect(page.getByText('Guardamos el borrador')).toBeVisible();
  expect(names).toEqual(['PATCH Casa sin guardar', 'POST Casa sin guardar (copia)']);
});

test('it is seen as the client will, without costs, and downloaded', async ({ page, isMobile }) => {
  await openQuote(page, 'draft', 'accountant');
  const [item] = quote.items;
  await page.route(`**/api/quotes/${quote.id}`, (route) => route.fulfill({ json: { ...quote, client_id: garcia.id, items: [{ ...item, unit_price_cents: 525_00 }] } }));
  await page.route('**/api/settings/organization', (route) => route.fulfill({ json: { name: 'Constructora López', phone: '7715550100', logo_file_id: null } }));
  let asked = 0;
  await page.route(`**/api/quotes/${quote.id}/pdf`, (route) => { asked += 1; return asked === 1 ? route.fulfill({ status: 202, json: { status: 'pending' } }) : route.fulfill({ status: 500, json: {} }); });
  await page.getByRole('link', { name: 'Ver como cliente' }).click();
  await expect(page.getByText('Preparada para Familia García')).toBeVisible();
  await expect(page.getByText('$525.00')).toBeVisible();
  await expect(page.getByText('$616,250.00')).toBeVisible();
  for (const secret of ['$425,000.00', '$106,250.00', '$420.00', '25 %']) await expect(page.getByText(secret)).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  await expect(page.getByRole('link', { name: 'Compartir' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Descargar PDF' }).filter({ visible: true }).click();
  await expect(page.getByText('No pudimos preparar el PDF')).toBeVisible();
  expect(asked).toBe(2);
  await page.unrouteAll();
  await openQuote(page, 'draft');
  await page.route('**/api/settings/organization', (route) => route.fulfill({ json: { name: 'Constructora López', phone: null, logo_file_id: null } }));
  await page.route(`**/api/quotes/${quote.id}`, (route) => route.fulfill({ json: { ...quote, items: [] } }));
  await page.goto(`/cotizaciones/${quote.id}/cliente`);
  await expect(page.getByRole('button', { name: 'Descargar PDF' }).filter({ visible: true })).toBeVisible();
  const share = page.getByRole('link', { name: 'Compartir' });
  await expect(share).toHaveCount(isMobile ? 1 : 0);
  if (isMobile) await expect(share).toHaveAttribute('href', `/cotizaciones/${quote.id}/enviar`);
});

test('a desktop has its copy and its preview beside the title, and only you see the costs', async ({ page, isMobile }) => {
  await openQuote(page, 'sent');
  await expect(page.getByRole('heading', { name: 'Solo tú ves esto' })).toBeVisible();
  for (const one of [page.getByRole('button', { name: 'Duplicar' }), page.getByRole('link', { name: 'Ver como cliente' })]) {
    await expect(one).toHaveCount(1);
    await expect(page.locator('.cc-shell__title').getByText((await one.textContent())!)).toBeVisible({ visible: !isMobile });
  }
  // A phone draws one line above the total row, and leaves out the columns without a total.
  if (isMobile) {
    const total = page.locator('tfoot tr');
    await expect(total).toHaveCSS('border-top-width', '2px');
    await expect(total.locator('td').first()).toHaveCSS('border-top-width', '0px');
    await expect(total.locator('td:empty')).not.toHaveCount(0);
    for (const cell of await total.locator('td:empty').all()) await expect(cell).toBeHidden();
  }
});

async function openSend(page: Page, { hasFile }: { hasFile: boolean }) {
  await page.addInitScript(() => {
    const log: object[] = [];
    Object.assign(window, { shared: log });
    navigator.canShare = () => true;
    navigator.share = async ({ text, files }: ShareData) => { log.push({ text, files: (files ?? []).map(({ name, type }) => `${name} ${type}`) }); };
  });
  await openQuote(page, 'draft');
  const shared = { ...quote, client_id: garcia.id, folio: 'COT-2026-0025', expires_on: '2026-02-26' };
  await page.route(`**/api/quotes/${quote.id}/share`, (route) => route.fulfill({ json: { token: 'empresa.secreto', quote: shared } }));
  await page.route(`**/api/quotes/${quote.id}/pdf`, (route) => (hasFile ? route.fulfill({ json: { status: 'ready', url: '/archivo.pdf' } }) : route.fulfill({ status: 500, json: {} })));
  await page.route('**/archivo.pdf', (route) => route.fulfill({ body: '%PDF', contentType: 'application/pdf' }));
  await page.route(`**/api/quotes/${quote.id}/send`, (route) => route.fulfill({ json: { ...shared, status: 'sent' } }));
  await page.getByRole('link', { name: 'Enviar al cliente' }).click();
  await page.getByRole('button', { name: 'Preparar el envío' }).click();
}
const sharedIn = (page: Page) => page.evaluate(() => (window as unknown as { shared: { text: string; files: string[] }[] }).shared);

test('it is shared with its PDF, and is sent only when the person says so', async ({ page }) => {
  await openSend(page, { hasFile: true });
  await page.getByRole('button', { name: 'Compartir' }).click();
  const dialog = page.getByRole('dialog', { name: '¿Ya la enviaste?' });
  await expect(dialog).toBeVisible();
  expect(await violations(page)).toEqual([]);
  const [first] = await sharedIn(page);
  expect(first!.files).toEqual(['COT-2026-0025.pdf application/pdf']);
  expect(first!.text).toMatch(/^Hola, Juan\. .*COT-2026-0025.*\/cotizacion\/empresa\.secreto$/);
  await dialog.getByRole('button', { name: 'Todavía no' }).click();
  await expect(page.getByText('Cotización enviada')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Abrir WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\/527715550101\?text=Hola/);
  await page.getByRole('button', { name: 'Ya la envié' }).click();
  await dialog.getByRole('button', { name: 'Sí, ya la envié' }).click();
  await expect(page.getByRole('heading', { name: 'Cotización enviada' })).toBeVisible();
  await expect(page.getByText('Vence el 26 feb 2026')).toBeVisible();
  const amount = (await page.locator('.cc-panel .cc-amount').boundingBox())!;
  expect(amount.y + amount.height).toBeLessThanOrEqual((await page.getByRole('link', { name: 'Ver lo que recibe el cliente' }).boundingBox())!.y);
  expect(await violations(page)).toEqual([]);
});

test('without the PDF the link leaves, and what is missing is said', async ({ page }) => {
  await openSend(page, { hasFile: false });
  await expect(page.getByText('El mensaje lleva el enlace')).toBeVisible();
  await page.getByRole('button', { name: 'Compartir' }).click();
  await expect(page.getByRole('dialog', { name: '¿Ya la enviaste?' })).toBeVisible();
  expect((await sharedIn(page))[0]!.files).toEqual([]);
  await page.route(`**/api/quotes/${quote.id}/share`, (route) => route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Completa la cotización antes de compartirla.', fields: { items: 'Agrega al menos un concepto.' } } } }));
  await page.reload();
  await page.getByRole('button', { name: 'Preparar el envío' }).click();
  await expect(page.getByText(/Agrega al menos un concepto/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Completar' })).toHaveAttribute('href', `/cotizaciones/${quote.id}/editar`);
});

test('an accepted quote becomes a project, with its place and manager', async ({ page }) => {
  await openQuote(page, 'sent');
  let state = 'sent';
  const sentBodies: object[] = [];
  await page.route(`**/api/quotes/${quote.id}`, (route) => route.fulfill({ json: { ...quote, status: state, client_id: garcia.id, folio: 'COT-2026-0025', location: 'Tulancingo, Hidalgo' } }));
  await page.route(`**/api/quotes/${quote.id}/decide`, (route) => { sentBodies.push(route.request().postDataJSON()); state = 'accepted'; return route.fulfill({ json: quote }); });
  await page.route('**/api/settings/team', (route) => route.fulfill({ json: { items: [{ id: 'm2', name: 'María Pérez', email: 'm@ejemplo.test', role: 'manager', status: 'active', is_me: false }, { id: 'm3', name: 'Residente', email: 'r@ejemplo.test', role: 'resident', status: 'active', is_me: false }] } }));
  await page.route(`**/api/quotes/${quote.id}/convert`, (route) => {
    const body = route.request().postDataJSON();
    sentBodies.push(body);
    return body.location ? route.fulfill({ status: 201, json: { id: 'obra', name: body.name } }) : route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos de la obra.', fields: { location: 'Escribe dónde está la obra.' } } } });
  });
  await page.getByRole('button', { name: 'Aceptada' }).click();
  await page.getByRole('button', { name: 'Sí, la aceptó' }).click();
  await expect(page.getByText('Marcamos la cotización como aceptada')).toBeVisible();
  await page.getByRole('button', { name: 'Crear la obra' }).click();
  await expect(page.getByLabel('Nombre de la obra')).toHaveValue('Casa residencial');
  await expect(page.getByLabel('Ubicación')).toHaveValue('Tulancingo, Hidalgo');
  await page.getByLabel('Ubicación').fill('');
  expect(await violations(page)).toEqual([]);
  // An empty date has no width of its own on Android.
  const widths = await Promise.all(['Inicio', 'Días'].map(async (name) => (await page.getByLabel(name).boundingBox())!.width));
  expect(widths[0]! / widths[1]!).toBeGreaterThan(0.95);
  await page.getByLabel('Inicio').fill('2026-02-09');
  await page.getByLabel('Días').fill('60');
  await page.getByLabel('Gerente').selectOption('María Pérez');
  await page.getByRole('button', { name: 'Crear obra' }).click();
  await expect(page.getByText('Escribe dónde está la obra.')).toBeVisible();
  await page.getByLabel('Ubicación').fill('Pachuca, Hidalgo');
  await page.getByRole('button', { name: 'Crear obra' }).click();
  await expect(page.getByText('Creamos la obra Casa residencial')).toBeVisible();
  expect(sentBodies[0]).toEqual({ decision: 'accepted' });
  expect(sentBodies.at(-1)).toEqual({ name: 'Casa residencial', location: 'Pachuca, Hidalgo', start_date: '2026-02-09', execution_days: 60, members: ['m2'] });
});

test('a rejection asks why, and who only reads cannot answer for the client', async ({ page }) => {
  await openQuote(page, 'sent');
  const bodies: object[] = [];
  await page.route(`**/api/quotes/${quote.id}/decide`, (route) => { bodies.push(route.request().postDataJSON()); return route.fulfill({ json: quote }); });
  await page.getByRole('button', { name: 'Más opciones' }).click();
  await page.getByRole('button', { name: /Marcar como rechazada/ }).click();
  await page.getByRole('button', { name: 'Marcar rechazada' }).click();
  await expect(page.getByText('Elige un motivo.')).toBeVisible();
  expect(bodies).toEqual([]);
  await page.getByLabel('Precio').check();
  await page.getByLabel('Nota (opcional)').fill('pidió 10 % menos');
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Marcar rechazada' }).click();
  await expect(page.getByText('Marcamos la cotización como rechazada')).toBeVisible();
  expect(bodies).toEqual([{ decision: 'rejected', reason: 'price', note: 'pidió 10 % menos' }]);
  await page.unrouteAll();
  await openQuote(page, 'sent', 'accountant');
  await expect(page.getByRole('link', { name: 'Ver como cliente' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Aceptada' })).toHaveCount(0);
});

test('a sent quote says what happened, is reminded, renewed and cancelled', async ({ page, isMobile }) => {
  await openQuote(page, 'sent');
  const now = new Date().toISOString();
  const tracking = { created_at: '2026-01-27T18:48:00.000Z', author: 'Roberto López', sent_at: '2026-01-27T18:55:00.000Z', first_viewed_at: now, decided_at: null, decision_source: null, decision_reason: null, has_project: false };
  const bodies: Record<string, unknown>[] = [];
  await page.route(`**/api/quotes/${quote.id}`, (route) => route.fulfill({ json: { ...quote, status: 'sent', client_id: garcia.id, folio: 'COT-2026-0025', expires_on: '2026-02-26', tracking } }));
  for (const action of ['duplicate', 'cancel']) {
    await page.route(`**/api/quotes/${quote.id}/${action}`, (route) => {
      const body = route.request().postDataJSON();
      bodies.push(body);
      return body.reason === '' ? route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa el motivo.', fields: { reason: 'Escribe por qué la cancelas.' } } } }) : route.fulfill({ json: quote });
    });
  }
  await page.reload();
  await expect(page.getByText('Creada por Roberto López')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Seguimiento' }).locator('li strong')).toHaveText(['La vio el cliente', 'Enviada', 'Creada por Roberto López']);
  await expect(page.getByText(/^Hoy \d\d:\d\d$/)).toBeVisible();
  await page.getByRole('button', { name: isMobile ? 'Recordar' : 'Enviar recordatorio' }).click();
  await page.getByLabel('Mensaje').fill('Hola, Juan. ¿Cómo vas?');
  await expect(page.getByRole('link', { name: 'Abrir WhatsApp' })).toHaveAttribute('href', `https://wa.me/527715550101?text=${encodeURIComponent('Hola, Juan. ¿Cómo vas?')}`);
  expect(await violations(page)).toEqual([]);
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar' }).click();
  await page.getByRole('button', { name: 'Más opciones' }).click();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: /Cancelar cotización/ }).click();
  await page.getByRole('button', { name: 'Cancelar cotización' }).click();
  await expect(page.getByText('Escribe por qué la cancelas.')).toBeVisible();
  await page.getByLabel('¿Por qué la cancelas?').fill('Cambió el proyecto');
  await page.getByRole('button', { name: 'Cancelar cotización' }).click();
  await expect(page.getByText('Cancelamos la cotización.')).toBeVisible();
  await page.getByRole('button', { name: 'Más opciones' }).click();
  await page.getByRole('button', { name: /Crear nueva versión/ }).click();
  await page.waitForURL(/\/editar$/); // its id is known once it was sent
  await expect(page).toHaveURL(new RegExp(`/cotizaciones/${String(bodies.at(-1)!.id)}/editar$`));
  expect(bodies.at(-1)!.client_id).toBe(garcia.id);
});

test('a sent quote is reminded from the phone footer or the tracking card, with its contact and totals', async ({ page, isMobile }) => {
  await openQuote(page, 'sent');
  const tracking = { created_at: '2026-01-27T18:48:00.000Z', author: null, sent_at: '2026-01-27T18:55:00.000Z', first_viewed_at: null, decided_at: null, decision_source: null, decision_reason: null, has_project: false };
  await page.route(`**/api/quotes/${quote.id}`, (route) => route.fulfill({ json: { ...quote, status: 'sent', client_id: garcia.id, tracking } }));
  await page.reload();
  const card = page.getByRole('region', { name: 'Seguimiento' });
  await expect(card.locator('li svg')).toHaveCount(2);
  await expect(card.getByRole('button', { name: 'Enviar recordatorio' })).toHaveCount(isMobile ? 0 : 1);
  const footer = page.locator('.cc-footer');
  if (isMobile) await expect(footer.getByRole('button')).toHaveText(['Recordar', 'Aceptada']);
  else await expect(page.getByRole('button', { name: 'Recordar', exact: true })).toHaveCount(0);
  const totalRow = page.getByRole('row', { name: /Total sin IVA/ });
  await expect(totalRow).toContainText('$425,000.00');
  await expect(totalRow).toContainText('$531,250.00');
  expect(await violations(page)).toEqual([]);
  await (isMobile ? footer : card).getByRole('button', { name: /Recordar|Enviar recordatorio/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Recordar cotización' });
  await expect(dialog.getByText('JG')).toBeVisible();
  await expect(dialog.getByText('Juan García')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toHaveCount(isMobile ? 0 : 1);
  expect(await violations(page)).toEqual([]);
  if (isMobile) await dialog.getByRole('button', { name: 'Cerrar' }).click();
  else await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Más opciones' }).click();
  await expect(page.getByRole('button', { name: /^Duplicar.*Crea un borrador igual/ })).toBeVisible();
});

test('who only reads is offered neither the reminder nor the copy', async ({ page }) => {
  await openQuote(page, 'sent', 'accountant');
  await expect(page.getByRole('link', { name: 'Ver como cliente' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Recordar|Enviar recordatorio/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Más opciones' }).click();
  await expect(page.getByRole('button', { name: /Duplicar/ })).toHaveCount(0);
});

test('who did not create a quote is not offered to change it, only to copy it', async ({ page }) => {
  await openQuote(page, 'sent');
  await expect(page.getByRole('button', { name: 'Aceptada' })).toBeVisible();
  await page.route(`**/api/quotes/${quote.id}`, (route) => route.fulfill({ json: { ...quote, can_update: false, status: 'sent', client_id: garcia.id, folio: 'COT-2026-0025' } }));
  await page.reload();
  await expect(page.getByRole('button', { name: 'Duplicar' })).toBeVisible();
  for (const name of ['Aceptada', 'Recordar']) await expect(page.getByRole('button', { name })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Volver a enviar' })).toHaveCount(0);
});

test('the link that reached somebody else is stopped, and is no longer offered', async ({ page }) => {
  await openQuote(page, 'sent');
  const tracking = { created_at: '2026-01-27T18:48:00.000Z', author: 'Roberto López', sent_at: '2026-01-27T18:55:00.000Z', first_viewed_at: null, decided_at: null, decision_source: null, decision_reason: null, has_project: false, has_link: true };
  await page.route(`**/api/quotes/${quote.id}`, (route) => route.fulfill({ json: { ...quote, status: 'sent', client_id: garcia.id, folio: 'COT-2026-0025', expires_on: '2026-02-26', tracking } }));
  let stopped = 0;
  await page.route(`**/api/quotes/${quote.id}/revoke-link`, (route) => { stopped += 1; tracking.has_link = false; return route.fulfill({ json: quote }); });
  await page.reload();
  await page.getByRole('button', { name: 'Más opciones' }).click();
  await page.getByRole('button', { name: /Desactivar enlace/ }).click();
  await expect(page.getByRole('dialog', { name: 'Desactivar enlace' })).toContainText('Quien tenga el enlace ya no podrá abrir la cotización ni responderla.');
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Desactivar enlace' }).click();
  await expect(page.getByText('Desactivamos el enlace.')).toBeVisible();
  expect(stopped).toBe(1);
  await page.getByRole('button', { name: 'Más opciones' }).click();
  await expect(page.getByRole('button', { name: /Cancelar cotización/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Desactivar enlace/ })).toHaveCount(0);
});
