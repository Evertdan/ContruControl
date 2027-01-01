import { expect, type Page, test } from '@playwright/test';
import { legible as violations } from './legible';

const [garcia, central, saved] = ['c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000001'];

async function open(page: Page, path: string, role = 'manager') {
  const server = { sent: [] as { method: string; path: string; body: Record<string, unknown> }[], problem: undefined as object | undefined, isArchived: false };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route('**/api/inventory/locations?*', (route) => route.fulfill({ json: { data: [{ id: garcia, name: 'Casa García', kind: 'project', project_id: 'p1' }, { id: central, name: 'Bodega central', kind: 'warehouse', project_id: null }], next_cursor: null } }));
  await page.route('https://storage.test/**', (route) => route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' } }));
  await page.route(/\/api\/(materials|files)/, (route) => {
    const [request, { pathname }] = [route.request(), new URL(route.request().url())];
    if (request.method() === 'GET') return route.fulfill({ json: { id: saved, version: 3, name: 'Cemento gris 50 kg', unit: 'bultos', category: null, archived_at: server.isArchived ? '2026-01-27T18:00:00Z' : null, photos: [] } });
    server.sent.push({ method: request.method(), path: pathname, body: request.postDataJSON() });
    if (server.problem) return route.fulfill({ status: 422, json: { error: server.problem } });
    if (pathname.endsWith('/archive')) server.isArchived = true;
    // Like one that had already arrived: what is tested here is who it belongs to.
    return route.fulfill({ status: 201, json: pathname === '/api/files' ? { upload: null } : {} });
  });
  await page.goto(path);
  return server;
}

test('a material is added with what there is, its cost, its minimum and a photo', async ({ page }) => {
  const server = await open(page, '/inventario/nuevo');
  server.problem = { code: 'VALIDATION_FAILED', message: 'Revisa los datos del material.', fields: { unit: 'Escribe la unidad.', 'start.is_in_costs': 'Di si ya está.', 'start.unit_cost_cents': 'Escribe el costo para cargarlo a la obra.' } };
  await page.getByLabel('Material', { exact: true }).fill('Cemento gris 50 kg');
  const question = page.getByRole('group', { name: '¿Este material ya está en los gastos de la obra?' });
  await page.getByLabel('Está en').selectOption('Bodega central');
  await expect(question).toHaveCount(0);
  await page.getByLabel('Está en').selectOption('Casa García');
  await question.getByLabel('No').check();
  const tax = page.getByRole('group', { name: '¿El costo unitario incluye IVA?' });
  await page.getByLabel('Cantidad').fill('12,5');
  await page.getByLabel('Costo unitario').fill('185');
  await page.getByLabel('Mínimo').fill('2,5');
  // Nothing is chosen for the person, and without an answer nothing is sent.
  await expect(tax.getByRole('radio', { checked: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Guardar material' }).click();
  await expect(tax.getByRole('alert')).toHaveText('Di si el costo incluye IVA.');
  expect(server.sent).toEqual([]);
  await tax.getByLabel('Sí, ya lo incluye').check();
  await expect(tax.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'Guardar material' }).click();
  await expect(page.getByText('Escribe la unidad.')).toBeVisible();
  await expect(question.getByRole('alert')).toHaveText('Di si ya está.');
  await expect(page.getByLabel('Costo unitario')).toHaveAccessibleDescription('Escribe el costo para cargarlo a la obra.');
  expect(await violations(page)).toEqual([]);
  server.problem = undefined;
  await page.getByLabel('Unidad').fill('bultos');
  await page.getByRole('button', { name: 'Guardar material' }).click();
  await expect(page.getByText('Material guardado')).toBeVisible();
  const { body } = server.sent.at(-1)!;
  expect(body).toEqual({ id: expect.any(String), name: 'Cemento gris 50 kg', unit: 'bultos', category: '', start: { location_id: garcia, quantity: '12.5', unit_cost_cents: 185_00, minimum_quantity: '2.5', is_in_costs: false, is_tax_included: true } });
  // It keeps its own height, after the block of the photos.
  const [button, photos] = [await page.getByRole('link', { name: 'Ver material' }).boundingBox(), await page.getByRole('region', { name: 'Fotos' }).boundingBox()];
  expect(button!.height).toBeLessThan(60);
  expect(button!.y).toBeGreaterThanOrEqual(photos!.y + photos!.height);
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await page.locator('input[type=file]').last().setInputFiles({ name: 'cemento.png', mimeType: 'image/png', buffer: pixel });
  await page.getByRole('button', { name: 'Subir fotos' }).click();
  await expect(page.getByText('Cemento gris 50 kg ya tiene sus fotos.')).toBeVisible();
  expect(server.sent.at(-1)).toMatchObject({ path: '/api/files', body: { material_id: body.id, type: 'image/jpeg' } });
  const view = page.getByRole('link', { name: 'Ver material' });
  await expect(view).toHaveAttribute('href', `/inventario/${String(body.id)}`);
});

test('without stock it is added alone', async ({ page }) => {
  const server = await open(page, '/inventario/nuevo');
  await page.getByLabel('Material', { exact: true }).fill('Arena');
  await page.getByLabel('Unidad').fill('m³');
  await page.getByRole('button', { name: 'Guardar material' }).click();
  await expect(page.getByText('Material guardado')).toBeVisible();
  expect(server.sent[0]!.body.start).toBeNull();
});

test('a material is archived and can be restored', async ({ page }) => {
  await open(page, `/inventario/${saved}/editar`);
  await expect(page.getByLabel('Unidad')).toHaveValue('bultos');
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Archivar' }).click();
  await page.getByRole('dialog', { name: 'Archivar material' }).getByRole('button', { name: 'Archivar' }).click();
  await expect(page.getByText('Este material está archivado.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restaurar' })).toBeVisible();
});

test('the form pairs its short fields', async ({ page, isMobile }) => {
  await open(page, '/inventario/nuevo');
  await expect(page.getByLabel('Mínimo en obra')).toHaveCount(0);
  await page.getByLabel('Está en').selectOption('Casa García');
  const top = async (label: string) => (await page.getByLabel(label).boundingBox())!.y;
  await expect(async () => expect(await top('Unidad')).toBe(await top('Mínimo en obra'))).toPass({ timeout: 20_000 });
  await expect(async () => expect(await top('Cantidad')).toBe(await top('Costo unitario'))).toPass({ timeout: 20_000 });
  const save = page.getByRole('button', { name: 'Guardar material' });
  if (isMobile) await expect(page.getByRole('region', { name: 'Acción principal' }).getByRole('button')).toHaveText('Guardar material');
  else await expect(async () => expect((await save.boundingBox())!.y).toBe((await page.getByRole('link', { name: 'Cancelar' }).boundingBox())!.y)).toPass({ timeout: 20_000 });
});

test('what only a project asks is no longer wrong in a warehouse', async ({ page }) => {
  const server = await open(page, '/inventario/nuevo');
  const cost = 'Escribe el costo para cargarlo a la obra.';
  const refuse = (fields: object) => { server.problem = { code: 'VALIDATION_FAILED', message: 'Revisa los datos del material.', fields }; };
  const [place, alert] = [page.getByLabel('Está en'), page.getByText('Revisa los datos del material.')];
  refuse({ unit: 'Escribe la unidad.', 'start.unit_cost_cents': cost });
  await page.getByLabel('Material', { exact: true }).fill('Arena');
  await place.selectOption('Casa García');
  await page.getByRole('button', { name: 'Guardar material' }).click();
  await expect(page.getByText(cost)).toBeVisible();
  await place.selectOption('Bodega central');
  await expect(page.getByText(cost)).toHaveCount(0);
  await expect(page.getByLabel('Costo unitario')).toHaveAttribute('aria-invalid', 'false');
  // The rest is still to correct.
  await expect(page.getByText('Escribe la unidad.')).toBeVisible();
  await expect(alert).toBeVisible();
  await place.selectOption('Casa García');
  refuse({ 'start.unit_cost_cents': cost });
  await page.getByRole('button', { name: 'Guardar material' }).click();
  await expect(page.getByText('Escribe la unidad.')).toHaveCount(0);
  await place.selectOption('Bodega central');
  await expect(alert).toHaveCount(0);
});
