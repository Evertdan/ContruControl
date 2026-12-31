import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const quote = {
  folio: 'COT-2026-0025', company: { name: 'Constructora López', phone: '7715550100', logo_url: null }, client_name: 'Familia García', project_name: 'Casa residencial García',
  issued_on: '2026-01-27', expires_on: '2026-02-26', status: 'sent', rounding_cents: 0, subtotal_cents: 53_125_000, tax_rate: '0.16', tax_cents: 8_500_000, total_cents: 61_625_000,
  advance_rate: '0.5', payment_terms: '50 % de anticipo y 50 % al finalizar', notes: null,
  items: [{ name: 'Cimentación', unit: 'm³', quantity: '25', unit_price_cents: 351_000, total_cents: 8_775_000 }, { name: 'Muro de block', unit: 'm²', quantity: '240', unit_price_cents: 52_500, total_cents: 12_600_000 }],
};
const open = async (page: Page, answer: object) => {
  await page.route('**/api/public/quotes/*', (route) => route.fulfill(answer));
  return page.goto('/cotizacion/empresa.secreto');
};

test('the client reads the quote without an account', async ({ page }) => {
  const response = await open(page, { json: quote });
  expect(response!.headers()).toMatchObject({ 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer' });
  await expect(page.getByRole('heading', { level: 1, name: 'Casa residencial García' })).toBeVisible();
  for (const text of ['Preparada para Familia García', 'Emitida el 27 ene 2026', 'Válida hasta el 26 feb 2026', '$3,510.00', '$87,750.00', 'IVA 16 %', '$616,250.00']) await expect(page.getByText(text, { exact: true })).toBeVisible();
  await expect(page.getByText('Forma de pago: 50 % de anticipo y 50 % al finalizar. Importes en MXN.')).toBeVisible();
  await expect(page.getByText('Anticipo: 50 % del total, al iniciar la obra.')).toBeVisible();
  await expect(page.getByText('Ajuste por redondeo')).toHaveCount(0);
  await expect(page.getByRole('link', { name: '771 555 0100' })).toHaveAttribute('href', 'tel:7715550100');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  // On a phone each amount ends where the total ends.
  await page.setViewportSize({ width: 390, height: 844 });
  const endOf = async (text: string) => { const box = await page.getByText(text, { exact: true }).boundingBox(); return Math.round(box!.x + box!.width); };
  expect(await endOf('$87,750.00')).toBe(await endOf('$616,250.00'));
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('an exempt quote says so, also before accepting it', async ({ page }) => {
  await open(page, { json: { ...quote, tax_kind: 'exempt', tax_rate: '0', tax_cents: 0, subtotal_cents: 58_225_000, total_cents: 58_225_000 } });
  await expect(page.getByText('Exento de IVA', { exact: true })).toBeVisible();
  await expect(page.getByText('IVA 0 %')).toHaveCount(0);
  await page.getByRole('button', { name: 'Aceptar cotización' }).click();
  await expect(page.getByText('Avisaremos a Constructora López que aceptas $582,250.00, exento de IVA.')).toBeVisible();
});

test('an answered quote says so, with its adjustment and notes', async ({ page }) => {
  await open(page, { json: { ...quote, status: 'accepted', rounding_cents: -34, notes: 'No incluye permisos.' } });
  await expect(page.getByText('Aceptaste esta cotización. Constructora López te contactará para iniciar.')).toBeVisible();
  await expect(page.getByText('-$0.34')).toBeVisible();
  await expect(page.getByText('Notas: No incluye permisos.')).toBeVisible();
});

test('a link that ended, too many attempts and failures explain what to do', async ({ page, context, request }) => {
  await open(page, { status: 404, json: {} });
  await expect(page.getByRole('heading', { name: 'Este enlace ya no funciona' })).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
  await open(page, { status: 429, json: {} });
  await expect(page.getByRole('heading', { name: 'Espera unos minutos' })).toBeVisible();
  await context.setOffline(true);
  await page.unroute('**/api/public/quotes/*');
  await page.getByRole('button', { name: 'Intentar de nuevo' }).click();
  await expect(page.getByRole('heading', { name: 'Sin conexión' })).toBeVisible();
  await context.setOffline(false);
  await page.route('**/api/public/quotes/*', (route) => route.fulfill({ json: quote }));
  await page.getByRole('button', { name: 'Intentar de nuevo' }).click();
  await expect(page.getByText('COT-2026-0025')).toBeVisible();
  const answer = await request.get('/api/public/quotes/no-es-un-enlace');
  expect([answer.status(), answer.headers()['x-robots-tag'], answer.headers()['referrer-policy']]).toEqual([404, 'noindex, nofollow', 'no-referrer']);
});

test('the client confirms the answer, and a failure lets them try again', async ({ page }) => {
  await open(page, { json: quote });
  const sent: unknown[] = [];
  let fails = true;
  await page.route('**/api/public/quotes/*/decide', async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill(fails ? { status: 503, body: 'x' } : { json: { ...quote, status: 'accepted' } });
  });
  await page.getByRole('button', { name: 'No me interesa' }).click();
  await expect(page.getByRole('dialog', { name: '¿Rechazar la cotización?' })).toBeVisible();
  await page.getByRole('button', { name: 'Regresar' }).click();
  expect(sent).toEqual([]);
  for (const failure of [true, false]) {
    fails = failure;
    await page.getByRole('button', { name: 'Aceptar cotización' }).click();
    await expect(page.getByText('Avisaremos a Constructora López que aceptas $616,250.00 con IVA.')).toBeVisible();
    await page.getByRole('button', { name: 'Sí, aceptar' }).click();
    if (fails) await expect(page.getByText('No pudimos enviar tu respuesta.')).toBeVisible();
  }
  await expect(page.getByText('Aceptaste esta cotización.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Aceptar cotización' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Descargar PDF' })).toBeVisible();
  expect(sent).toEqual([{ decision: 'accepted' }, { decision: 'accepted' }]);
});

test('an answer that arrives late shows how the quote is now', async ({ page }) => {
  let status = 'sent';
  let code = 429;
  await page.route('**/api/public/quotes/*', (route) => route.fulfill({ json: { ...quote, status } }));
  await page.route('**/api/public/quotes/*/decide', (route) => route.fulfill({ status: code, json: {} }));
  await page.goto('/cotizacion/empresa.secreto');
  await page.getByRole('button', { name: 'No me interesa' }).click();
  await page.getByRole('button', { name: 'Sí, rechazar' }).click();
  await expect(page.getByText('Hubo muchos intentos desde tu conexión.')).toBeVisible();
  [status, code] = ['accepted', 409];
  await page.getByRole('button', { name: 'No me interesa' }).click();
  await page.getByRole('button', { name: 'Sí, rechazar' }).click();
  await expect(page.getByText('Aceptaste esta cotización.')).toBeVisible();
});

test('downloads the PDF when the server finishes it, and says when it cannot', async ({ page }) => {
  await open(page, { json: quote });
  const answers = [429, 202, 200, 404];
  await page.route('**/api/public/quotes/*/pdf', (route) => route.fulfill({ status: answers.shift(), json: { url: 'https://archivos.test/x' } }));
  await page.route('https://archivos.test/x', (route) => route.fulfill({ contentType: 'application/pdf', headers: { 'content-disposition': 'attachment; filename="COT-2026-0025.pdf"' }, body: '%PDF-1.4' }));
  const button = page.getByRole('button', { name: 'Descargar PDF' });
  await button.click();
  await expect(page.getByText('Hubo muchos intentos desde tu conexión. Espera unos minutos.')).toBeVisible();
  const download = page.waitForEvent('download');
  await button.click();
  await expect(page.getByRole('button', { name: 'Preparando el PDF' })).toBeVisible();
  expect((await download).suggestedFilename()).toBe('COT-2026-0025.pdf');
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.getByText('Este enlace ya no funciona.')).toBeVisible();
});
