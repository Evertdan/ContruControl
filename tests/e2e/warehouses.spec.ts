import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

async function open(page: Page, role = 'manager') {
  const server = { rows: [{ id: 'c1', version: 2, name: 'Bodega central', kind: 'warehouse', project_id: null, isArchived: false }, { id: 'c2', version: 1, name: 'Casa García', kind: 'project', project_id: 'p1', isArchived: false }], problem: undefined as object | undefined, sent: [] as object[] };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route('**/api/inventory/locations**', (route) => {
    const [request, { pathname, searchParams }] = [route.request(), new URL(route.request().url())];
    if (request.method() === 'GET') return route.fulfill({ json: { data: server.rows.filter(({ isArchived }) => isArchived === (searchParams.get('archived') === 'true')), next_cursor: null } });
    server.sent.push({ path: pathname, body: request.postDataJSON() });
    if (server.problem) return route.fulfill({ status: 409, json: { error: server.problem } });
    const [, , , , id, action] = pathname.split('/');
    const one = server.rows.find((row) => row.id === id);
    if (action) one!.isArchived = action === 'archive';
    else if (one) one.name = request.postDataJSON().name;
    else server.rows.push({ ...request.postDataJSON(), version: 1, kind: 'warehouse', project_id: null, isArchived: false });
    return route.fulfill({ json: {} });
  });
  await page.goto('/inventario/bodegas');
  return server;
}
const list = (page: Page) => page.getByRole('list', { name: 'Lista de bodegas' }).getByRole('listitem');

test('a warehouse is added and renamed; the place of a project is not here', async ({ page }) => {
  const server = await open(page);
  await expect(list(page)).toHaveCount(1);
  await expect(list(page).first()).toHaveCSS('border-top-width', '0px'); // the card is already its edge
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await page.getByRole('button', { name: 'Agregar bodega' }).click();
  await page.getByLabel('Nombre').fill('Bodega Norte');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(list(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'Editar Bodega central' }).click();
  await page.getByLabel('Nombre').fill('Bodega Sur');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Bodega Sur')).toBeVisible();
  expect(server.sent).toEqual([{ path: '/api/inventory/locations', body: { id: expect.any(String), name: 'Bodega Norte' } }, { path: '/api/inventory/locations/c1', body: { name: 'Bodega Sur', version: 2 } }]);
});

test('one with something inside is not archived; empty, it is, and it comes back', async ({ page }) => {
  const server = await open(page);
  server.problem = { code: 'INVALID_TRANSITION', message: 'Esta bodega tiene material.' };
  await page.getByRole('button', { name: 'Archivar Bodega central' }).click();
  await expect(page.getByText('Esta bodega tiene material.')).toBeVisible();
  server.problem = undefined;
  await page.getByRole('button', { name: 'Archivar Bodega central' }).click();
  await expect(page.getByText('Aún no tienes bodegas')).toBeVisible();
  await page.getByRole('button', { name: 'Archivadas' }).click();
  await page.getByRole('button', { name: 'Restaurar Bodega central' }).click();
  await expect(page.getByText('No hay bodegas archivadas')).toBeVisible();
});
