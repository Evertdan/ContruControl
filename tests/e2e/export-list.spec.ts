import { expect, test } from '@playwright/test';
import { exportSays } from './exported';
import { legible } from './legible';

test('a list goes out as it is on the screen, or complete, and says what went wrong', async ({ page }) => {
  const asked: unknown[] = [];
  let refuse = false;
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'admin', project_ids: [], limits: {} } } }));
  await page.route('**/api/clients?*', (route) => route.fulfill({ json: { data: [{ id: 'c1', name: 'Familia García', phone: '7715550101', active_projects: 1, suspended_projects: 0, contract_cents: 0, balance_cents: 0 }], next_cursor: null, totals: { count: 1, contract_cents: 0, balance_cents: 0 } } }));
  await page.route('**/api/exports', (route) => {
    const body = route.request().postDataJSON();
    asked.push(body);
    if (refuse) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'La lista pasa de 5,000 registros. Fíltrala para exportarla.' } } });
    return body.format === 'pdf' ? route.fulfill({ json: { url: '/brand/app-icon-192.png' } }) : route.fulfill({ contentType: 'text/csv', body: 'Cliente' });
  });
  await page.goto('/clientes');
  await page.getByRole('button', { name: 'Exportar' }).click();
  const sheet = page.getByRole('dialog', { name: 'Exportar clientes' });
  await expect(sheet.getByLabel('Todo')).toHaveCount(0);
  // The three formats share one row, in the order of the mockup.
  const formats = await Promise.all(['Excel', 'PDF', 'CSV'].map(async (name) => (await sheet.locator('label', { hasText: name }).boundingBox())!));
  expect(new Set(formats.map(({ y }) => y)).size).toBe(1);
  expect(formats.map(({ x }) => x)).toEqual(formats.map(({ x }) => x).toSorted((a, b) => a - b));
  expect(await legible(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Cancelar' }).click();
  await expect(sheet).toHaveCount(0);
  expect(asked).toEqual([]);
  await page.getByRole('button', { name: 'Exportar' }).click();
  refuse = true;
  await sheet.getByRole('button', { name: 'Exportar' }).click();
  await expect(sheet.getByText(/pasa de 5,000 registros/)).toBeVisible();
  refuse = false;
  await sheet.getByRole('button', { name: 'Cerrar' }).click();
  const found = page.waitForResponse(/clients\?.*q=garc/);
  await page.getByRole('searchbox').fill('garcía');
  await found;
  await page.getByRole('button', { name: 'Exportar' }).click();
  await sheet.getByLabel(/^CSV/).check();
  await sheet.getByRole('button', { name: 'Exportar' }).click();
  const file = page.waitForEvent('download');
  await sheet.getByRole('link', { name: 'Descargar' }).click();
  expect((await file).suggestedFilename()).toBe('Clientes.csv');
  await sheet.getByRole('button', { name: 'Cerrar' }).click();
  await page.getByRole('button', { name: 'Exportar' }).click();
  await sheet.getByLabel(/^PDF/).check();
  await sheet.getByLabel('Todo').check();
  await sheet.getByRole('button', { name: 'Exportar' }).click();
  await expect(page.getByRole('dialog', { name: 'Clientes en PDF' }).getByRole('link', { name: 'Descargar' })).toBeVisible();
  expect(asked).toEqual([{ type: 'clients', format: 'xlsx', filters: {} }, { type: 'clients', format: 'csv', filters: { q: 'garcía' } }, { type: 'clients', format: 'pdf', filters: {} }]);
});

test('the clients that go out are counted with what they owe', async ({ page }) => {
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'admin', project_ids: [], limits: {} } } }));
  // The server counts the whole list with its filter, also when only a page is here.
  await page.route('**/api/clients?*', (route) => route.fulfill({ json: { data: [{ id: 'c1', name: 'Familia García', phone: '7715550101', active_projects: 1, suspended_projects: 0, contract_cents: 0, balance_cents: 0 }], next_cursor: 'more', totals: { count: 60, contract_cents: 0, balance_cents: 9_000_00 } } }));
  await page.goto('/clientes');
  await exportSays(page, '60 clientes, $9,000.00 por cobrar.');
});
