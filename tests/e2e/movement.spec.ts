import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const id = '60000000-0000-4000-8000-000000000001';
const movement = {
  id, folio: 'MOV-2026-0001', version: 3, type: 'expense', status: 'approved', category: 'materials', description: 'Cemento, 50 bultos', occurred_on: '2026-01-18', subtotal_cents: 7_974_14, tax_cents: 1_275_86, total_cents: 9_250_00,
  payment_method: 'transfer', has_invoice: true, source_type: 'direct', created_by: 'luis', project_id: 'p', budget_category_id: 'l', required_approver: null, decision_reason: null,
  names: { project: 'Casa García', supplier: 'Materiales del Centro', author: 'Luis Hernández', decider: 'María Pérez' }, budget_line: { name: 'Estructura', budget_cents: 95_000_00, spent_cents: 9_250_00 },
  files: [{ id: 'f1', name: 'ticket.jpg', type: 'image/jpeg', status: 'ready' }, { id: 'f2', name: 'factura.xml', type: 'application/xml', status: 'ready' }, { id: 'f3', name: 'otra.jpg', type: 'image/jpeg', status: 'pending' }],
};
type Shown = Partial<Record<keyof typeof movement, unknown>>;
/** The server answers with `saved`, which each test can change. */
async function open(page: Page, role: string, saved: { movement: Shown }) {
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'yo', profile: { name: 'María' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p'] } } }));
  await page.route(`**/api/transactions/${id}`, (route) => route.fulfill({ json: { ...movement, ...saved.movement } }));
  await page.route('**/api/files/*', async (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"/>' }));
  await page.goto(`/finanzas/${id}`);
  await expect(page.getByRole('heading', { name: 'Datos' })).toBeVisible();
}
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id: rule }) => rule);

test('a movement shows its data and receipts, and is cancelled with a reason', async ({ page }) => {
  const saved: { movement: Shown } = { movement: {} };
  await open(page, 'admin', saved);
  for (const text of ['$7,974.14', '$1,275.86', '$9,250.00', 'Aprobado', 'Estructura', 'Materiales del Centro', 'Transferencia', 'Sí, XML adjunto', 'Luis Hernández', 'María Pérez']) await expect(page.getByText(text, { exact: true })).toBeVisible();
  await expect(page.getByAltText('Abrir ticket.jpg')).toBeVisible();
  await expect(page.getByRole('link', { name: 'factura.xml' })).toHaveAttribute('href', '/api/files/f2');
  await expect(page.getByText('Todavía no termina de subir desde el teléfono de quien lo tomó.')).toBeVisible();
  expect(await violations(page)).toEqual([]);

  const asked: unknown[] = [];
  await page.route(`**/api/transactions/${id}/cancel`, (route) => {
    asked.push(route.request().postDataJSON());
    if (asked.length === 1) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa el motivo.', fields: { reason: 'Escribe el motivo, de al menos 3 letras.' } } } });
    saved.movement = { status: 'cancelled', decision_reason: 'Se registró dos veces' };
    return route.fulfill({ json: {} });
  });
  await page.getByRole('button', { name: 'Cancelar gasto' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('Se quitan $9,250.00 de los gastos de Casa García.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Cancelar gasto' }).click();
  await expect(sheet.getByText('Escribe el motivo, de al menos 3 letras.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await sheet.getByLabel('Motivo').fill('Se registró dos veces');
  await sheet.getByRole('button', { name: 'Cancelar gasto' }).click();
  await expect(page.getByText('Motivo: Se registró dos veces')).toBeVisible();
  await expect(page.getByText('Cancelado', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancelar gasto' })).toHaveCount(0);
  expect(asked[1]).toEqual({ version: 3, reason: 'Se registró dos veces' });
});

test('only who corrects the books cancels, and never what comes from a payment', async ({ page }) => {
  await open(page, 'resident', { movement: { budget_line: undefined } });
  await expect(page.getByRole('button', { name: 'Cancelar gasto' })).toHaveCount(0);
  await expect(page.getByText('Partida')).toHaveCount(0);
  await page.unrouteAll();
  await open(page, 'accountant', { movement: { source_type: 'payable_payment' } });
  await expect(page.getByText('Este movimiento viene de otro registro.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancelar gasto' })).toHaveCount(0);
});
