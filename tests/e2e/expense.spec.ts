import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const garcia = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García', status: 'active' };
const nave = { id: '30000000-0000-4000-8000-000000000002', name: 'Nave Sur', status: 'suspended' };
const walls = { id: '40000000-0000-4000-8000-000000000001', name: 'Albañilería' };
const company = { id: 'a', tax_rate: '0.16', auto_approve_limit_cents: 2_000_00, manager_approve_limit_cents: 20_000_00 };

/** A phone with its data downloaded. `isOffline` cuts what is sent and `answer` is what the server says of each expense. */
async function open(page: Page, role = 'resident', expenses: { id: string }[] = [], path = '/finanzas/gasto') {
  const phone = { isOffline: false, sent: [] as Record<string, unknown>[], answer: { status: 'applied' } as object };
  const records = [['company', company], ['project', garcia], ['project', nave], ['budget', { id: garcia.id, categories: [walls], items: [] }], ...expenses.map((one) => ['expense', one] as const)] as const;
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [garcia.id, nave.id], limits: company } } }));
  await page.route('**/api/sync/pull**', (route) => (phone.isOffline ? route.abort() : route.fulfill({ json: { changes: records.map(([type, record]) => ({ type, id: record.id, operation: 'upsert', record })), next_cursor: 'c1', has_more: false, project_ids: [garcia.id, nave.id], is_first: true } })));
  await page.route('**/api/sync/push', (route) => {
    if (phone.isOffline) return route.abort();
    const { operations } = route.request().postDataJSON() as { operations: { id: string; payload: Record<string, unknown> }[] };
    phone.sent.push(...operations.map(({ payload }) => payload));
    return route.fulfill({ json: { results: operations.map(({ id, payload }) => ({ id, record: { id: payload.id, version: 1 }, ...phone.answer })) } });
  });
  await page.goto(path);
  if (path === '/finanzas/gasto') await expect(page.getByLabel('¿Cuánto pagaste?')).toBeVisible();
  return phone;
}
const save = (page: Page) => page.getByRole('button', { name: 'Guardar gasto' }).filter({ visible: true }).click();
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

test('an expense is saved without a signal, says who approves it and leaves when it comes back', async ({ page, isMobile }) => {
  const phone = await open(page);
  const cancel = page.getByRole('link', { name: 'Cancelar', exact: true });
  if (isMobile) await expect(cancel).toBeHidden();
  else await expect(cancel).toHaveAttribute('href', '/finanzas');
  phone.isOffline = true;
  // Nothing passes the edge of the screen: a phone would shrink the page and move its buttons.
  expect(await page.evaluate(() => [...document.querySelectorAll('body *')].filter((one) => one.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((one) => `${one.tagName}.${one.className}`))).toEqual([]);
  // The only active project is already chosen.
  await expect(page.getByLabel('Obra', { exact: true })).toHaveValue(garcia.id);
  await save(page);
  for (const text of ['Escribe cuánto pagaste, por ejemplo 1,250.00.', 'Elige una categoría.', 'Escribe al menos 3 letras.']) await expect(page.getByText(text)).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('¿Cuánto pagaste?').fill('3,480.00');
  await expect(page.getByText('Pasa de $2,000. Lo autoriza tu gerente.')).toBeVisible();
  await page.getByRole('radio', { name: 'Renta de maquinaria' }).check();
  await page.getByLabel('Descripción').fill('Renta de revolvedora');
  await page.getByLabel('Partida (opcional)').selectOption('Albañilería');
  // Over $2,000 in cash the VAT of an invoice is lost, and it says so before saving.
  const isLost = page.getByText('Más de $2,000 en efectivo: el IVA no se recupera y se suma al costo.');
  await expect(page.getByLabel('Forma de pago')).toHaveValue('cash');
  await expect(isLost).toBeHidden();
  await page.getByLabel('¿Tienes factura?').selectOption('Sí, IVA $480.00');
  await expect(isLost).toBeVisible();
  await page.getByLabel('¿Cuánto pagaste?').fill('2,000.00');
  await expect(isLost).toBeHidden();
  // Fuel has no limit: in cash it is always lost.
  await page.getByRole('radio', { name: 'Combustible' }).check();
  await expect(page.getByText('Combustible en efectivo: el IVA no se recupera y se suma al costo.')).toBeVisible();
  await page.getByRole('radio', { name: 'Renta de maquinaria' }).check();
  await page.getByLabel('¿Cuánto pagaste?').fill('3,480.00');
  await expect(isLost).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('Forma de pago').selectOption('Transferencia');
  await expect(isLost).toBeHidden();
  await save(page);
  await expect(page.getByText('Guardado en este dispositivo')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver pendientes' })).toHaveAttribute('href', '/pendientes');
  expect(await violations(page)).toEqual([]);
  expect(phone.sent).toEqual([]);

  await page.getByRole('button', { name: 'Registrar otro gasto' }).click();
  await expect(page.getByLabel('Forma de pago')).toHaveValue('transfer');
  await expect(page.getByLabel('¿Cuánto pagaste?')).toHaveValue('');
  // What waits in the phone also counts for the limit of the day.
  await page.getByLabel('¿Cuánto pagaste?').fill('100');
  await expect(page.getByText('Con lo que ya registraste ese día, pasa de $2,000. Lo autoriza tu gerente.')).toBeVisible();

  phone.isOffline = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => phone.sent.length).toBe(1);
  expect(phone.sent[0]).toMatchObject({ type: 'expense', total_cents: 3_480_00, has_invoice: true, category: 'machinery_rental', payment_method: 'transfer', description: 'Renta de revolvedora', project_id: garcia.id, budget_category_id: walls.id });
});

test('what the server refuses stays in the phone with its reason', async ({ page }) => {
  const phone = await open(page, 'admin');
  phone.answer = { status: 'rejected', error: { code: 'INVALID_TRANSITION', message: 'Esta obra está detenida.' } };
  await expect(page.getByText('Como administrador, queda aprobado al guardar.')).toBeVisible();
  await page.getByLabel('Obra', { exact: true }).selectOption('Nave Sur (suspendida)');
  await page.getByLabel('¿Cuánto pagaste?').fill('860');
  await page.getByRole('radio', { name: 'Materiales' }).check();
  await page.getByLabel('Descripción').fill('Clavo y alambre');
  await save(page);
  await expect(page.getByText('El servidor no aceptó este gasto')).toBeVisible();
  await expect(page.getByText('Esta obra está detenida. Sigue guardado en este dispositivo.')).toBeVisible();
});

test('each person sees their own expenses, also the ones that wait in the phone', async ({ page }) => {
  const one = { id: '60000000-0000-4000-8000-000000000001', type: 'expense', description: 'Renta de retroexcavadora', category: 'machinery_rental', occurred_on: '2026-01-26', total_cents: 24_350_00, project_id: garcia.id, status: 'pending', required_approver: 'admin', decision_reason: null as string | null, created_by: 'luis' };
  const phone = await open(page, 'resident', [
    one,
    { ...one, id: '60000000-0000-4000-8000-000000000002', description: 'Grava y arena', occurred_on: '2026-01-25', total_cents: 1_250_00, status: 'rejected', decision_reason: 'Falta el ticket' },
    { ...one, id: '60000000-0000-4000-8000-000000000003', description: 'De otra persona', created_by: 'ana' },
  ], '/finanzas');
  await expect(page.getByText('26 ene 2026 · Casa García · autoriza un administrador')).toBeVisible();
  for (const text of ['Por autorizar', 'Rechazado', 'Falta el ticket', '$1,250.00']) await expect(page.getByText(text, { exact: true })).toBeVisible();
  await expect(page.getByText('De otra persona')).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  phone.isOffline = true;
  await page.getByRole('link', { name: 'Registrar gasto' }).click();
  await page.getByLabel('¿Cuánto pagaste?').fill('860');
  await page.getByRole('radio', { name: 'Materiales' }).check();
  await page.getByLabel('Descripción').fill('Clavo y alambre');
  await save(page);
  await page.getByRole('link', { name: 'Ver mis gastos' }).click();
  await expect(page.getByText('Por subir')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Clavo y alambre' })).toContainText('$860.00');
});

test('a receipt is reviewed, travels after its expense and a wrong file says why', async ({ page, isMobile }) => {
  const phone = await open(page);
  const uploads: Record<string, unknown>[] = [];
  await page.route('**/api/files', (route) => { uploads.push(route.request().postDataJSON()); return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_ERROR', message: 'No' } } }); });
  const receipts = page.getByRole('region', { name: 'Comprobantes' });
  const photo = { name: 'ticket.png', mimeType: 'image/png', buffer: await page.screenshot() };
  const pick = (name: string, file: typeof photo) => receipts.getByLabel(name).setInputFiles(file);
  await pick('Elegir archivo', { name: 'notas.txt', mimeType: 'text/plain', buffer: Buffer.from('hola') });
  await expect(page.getByText('Usa una foto, un PDF o un XML.')).toBeVisible();
  await pick(isMobile ? 'Tomar foto' : 'Elegir archivo', photo);
  await expect(page.getByAltText('Vista previa')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Repetir' }).click();
  await expect(receipts.getByRole('listitem')).toHaveCount(0);
  await pick('Elegir archivo', photo);
  await page.getByRole('button', { name: 'Usar foto' }).click();
  await pick('Elegir archivo', { name: 'factura.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 factura') });
  await expect(receipts.getByRole('listitem')).toHaveCount(2);
  await page.getByRole('button', { name: 'Quitar factura.pdf' }).click();
  await expect(receipts.getByRole('listitem')).toHaveText(/ticket\.jpg/);
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('¿Cuánto pagaste?').fill('860');
  await page.getByRole('radio', { name: 'Materiales' }).check();
  await page.getByLabel('Descripción').fill('Clavo y alambre');
  await save(page);
  await expect.poll(() => uploads.length).toBeGreaterThan(0);
  expect(uploads[0]).toMatchObject({ transaction_id: phone.sent[0]!.id, name: 'ticket.jpg', type: 'image/jpeg' });
});

test('a receipt is dropped on its place, one at a time and up to five', async ({ page, isMobile }) => {
  await open(page);
  const receipts = page.getByRole('region', { name: 'Comprobantes' });
  const drop = async (...names: string[]) => receipts.dispatchEvent('drop', { dataTransfer: await page.evaluateHandle((all) => {
    const data = new DataTransfer();
    for (const name of all) data.items.add(new File([name.endsWith('.pdf') ? '%PDF-1.7 factura' : 'hola'], name, { type: name.endsWith('.pdf') ? 'application/pdf' : 'text/plain' }));
    return data;
  }, names) });
  if (!isMobile) await expect(receipts.getByText('Arrastra un archivo aquí o elígelo.')).toBeVisible();
  await drop('a.pdf', 'b.pdf');
  await expect(receipts.getByText('Arrastra un archivo a la vez.')).toBeVisible();
  await drop('notas.txt');
  await expect(receipts.getByText('Usa una foto, un PDF o un XML.')).toBeVisible();
  for (const [place, name] of ['1.pdf', '2.pdf', '3.pdf', '4.pdf', '5.pdf'].entries()) {
    await drop(name);
    await expect(receipts.getByRole('listitem')).toHaveCount(place + 1);
  }
  await expect(receipts.getByRole('alert')).toHaveCount(0);
  await drop('6.pdf');
  await expect(receipts.getByText('Puedes agregar hasta 5.')).toBeVisible();
  await expect(receipts.getByRole('listitem')).toHaveCount(5);
  expect(await violations(page)).toEqual([]);
});
