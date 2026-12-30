import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const sign = (party: string, signer_name: string) => ({ party, signer_name, signed_at: '2026-01-22T17:00:00Z', signature_file_id: party });
const base = {
  id: 'e1', version: 3, folio: 'EST-2026-0003' as string | null, status: 'sent', status_reason: null, created_by: 'ana', project_id: 'p1', issue_date: '2026-01-22', due_date: '2026-01-29', notes: 'Avance de enero',
  subtotal_cents: 37_000_00, amortization_rate: '0.3', amortization_cents: 11_100_00, tax_rate: '0.16', tax_cents: 4_144_00, total_cents: 30_044_00, signed_pdf_file_id: null, photos: [], signatures: [sign('client', 'Juan García'), sign('contractor', 'Roberto López')],
  items: [{ budget_item_id: 'c1', name: 'Cimentación', unit: 'lote', category: 'Obra negra', quantity: '1', budget_quantity: '1', total_cents: 25_000_00 }, { budget_item_id: 'c2', name: 'Muros planta baja', unit: 'm²', category: 'Obra negra', quantity: '80', budget_quantity: '100', total_cents: 12_000_00 }],
};
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, more: object = {}, role = 'manager') {
  const server = { estimate: { ...base, ...more }, refuse: '', sent: [] as { path: string; body: object }[] };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route('**/api/projects/p1', (route) => route.fulfill({ json: { id: 'p1', name: 'Casa García' } }));
  await page.route(/\/api\/estimates\/e1/, async (route) => {
    if (route.request().method() === 'GET') {
      // After a change, the new state takes a moment to arrive.
      if (server.sent.length > 0) await new Promise((done) => setTimeout(done, 700));
      return route.fulfill({ json: server.estimate });
    }
    const path = new URL(route.request().url()).pathname.split('/').at(-1)!;
    server.sent.push({ path, body: route.request().postDataJSON() });
    if (server.refuse) return route.fulfill({ status: 409, json: { error: { code: 'INVALID_TRANSITION', message: server.refuse } } });
    const status = { send: 'sent', reopen: 'draft', cancel: 'cancelled', decide: route.request().postDataJSON().decision }[path];
    Object.assign(server.estimate, { status, version: server.estimate.version + 1 });
    return route.fulfill({ json: server.estimate });
  });
  await page.goto('/estimaciones/e1');
  return server;
}

test('a signed estimate is approved and says what is left to collect', async ({ page }) => {
  const server = await open(page);
  for (const text of ['80%', '−$11,100.00', 'Juan García', 'Roberto López', 'Avance de enero']) await expect(page.getByText(text, { exact: true }).first()).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Aprobada' }).click();
  await page.getByRole('button', { name: 'Sí, la aprobó' }).click();
  await expect(page.getByText('Se creó la cuenta por cobrar')).toBeVisible();
  await expect(page.getByText('Vence el 29 ene 2026')).toBeVisible();
  expect(server.sent).toEqual([{ path: 'decide', body: { version: 3, decision: 'approved' } }]);
});

test('without both signatures it is not approved, and rejecting asks why', async ({ page }) => {
  const server = await open(page, { signatures: [sign('client', 'Juan García')] });
  await expect(page.getByText('Firma el contratista')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Aprobada' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Rechazada' }).click();
  await page.getByRole('button', { name: 'Marcar rechazada' }).click();
  await expect(page.getByText('Escribe el motivo, de al menos 3 letras.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('Motivo').fill('Falta medir los muros');
  await page.getByRole('button', { name: 'Marcar rechazada' }).click();
  await page.getByRole('button', { name: 'Corregir' }).click();
  await page.getByRole('button', { name: 'Regresar a borrador' }).click();
  await expect(page.getByRole('link', { name: 'Editar' })).toBeVisible();
  expect(server.sent).toEqual([{ path: 'decide', body: { version: 3, decision: 'rejected', reason: 'Falta medir los muros' } }, { path: 'reopen', body: { version: 4 } }]);
});

test('one with payments is not cancelled, and says why', async ({ page }) => {
  const server = await open(page, { status: 'paid' }, 'admin');
  server.refuse = 'Esta estimación ya tiene cobros. Cancela primero el cobro.';
  await page.getByRole('button', { name: 'Cancelar estimación' }).click();
  const sheet = page.getByRole('dialog', { name: 'Cancelar estimación' });
  await sheet.getByLabel('Motivo').fill('Se duplicó');
  await sheet.getByRole('button', { name: 'Cancelar estimación' }).click();
  await expect(sheet.getByText(server.refuse)).toBeVisible();
});

test('a resident only edits the own draft, without amounts', async ({ page }) => {
  const items = base.items.map(({ total_cents: _, ...one }) => one);
  const hidden = { subtotal_cents: undefined, amortization_cents: undefined, tax_cents: undefined, total_cents: undefined, items, signatures: [] };
  await open(page, { ...hidden, status: 'draft', folio: null }, 'resident');
  await expect(page.getByRole('link', { name: 'Editar' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Enviar a firma|Compartir PDF|Cancelar/ })).toHaveCount(0);
  await expect(page.getByText(/\$/)).toHaveCount(0);
  await open(page, { ...hidden, status: 'draft', folio: null, created_by: 'otra' }, 'resident');
  await expect(page.getByText('80%')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Editar' })).toHaveCount(0);
});

test('what is collected and the PDF are offered once, beside the title of a desktop', async ({ page, isMobile }) => {
  await open(page, { status: 'approved', receivable_id: 'r1' }, 'admin');
  const collect = page.getByRole('link', { name: 'Registrar cobro' });
  await expect(collect).toHaveCount(1);
  await expect(collect).toHaveAttribute('href', '/finanzas/cobro/r1/registrar');
  const pdf = page.getByRole('button', { name: /(Compartir|Descargar) PDF/ });
  await expect(pdf).toHaveCount(1);
  await expect(pdf).toHaveText(isMobile ? 'Compartir PDF' : 'Descargar PDF');
  if (!isMobile) for (const one of [collect, pdf]) await expect(page.locator('.cc-shell__title').locator(one)).toBeVisible();
  expect(await violations(page)).toEqual([]);
});
