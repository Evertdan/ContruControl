import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

test('photos are added to a draft, and only the missing ones go up again', async ({ page }) => {
  const estimate = { id: 'e1', version: 1, folio: null, status: 'draft', status_reason: null, created_by: 'ana', project_id: 'p1', issue_date: '2026-01-22', due_date: '2026-01-29', notes: null, items: [], signatures: [], photos: [] as object[] };
  const asked: Record<string, unknown>[] = [];
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'resident', project_ids: ['p1'], limits: {} } } }));
  await page.route('**/api/projects/p1', (route) => route.fulfill({ json: { id: 'p1', name: 'Casa García' } }));
  await page.route('**/api/estimates/e1', (route) => route.fulfill({ json: estimate }));
  await page.route('**/api/files/*', (route) => route.fulfill({ body: png, contentType: 'image/png' }));
  await page.route('**/api/files', (route) => {
    asked.push(route.request().postDataJSON());
    if (asked.length === 2) return route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'Algo falló de nuestro lado.' } } });
    estimate.photos.push({ id: asked.at(-1)!.id, status: 'ready' });
    return route.fulfill({ json: { upload: null } });
  });
  await page.goto('/estimaciones/e1');
  await expect(page.getByText('Aún no tiene fotos.')).toBeVisible();
  await page.getByRole('button', { name: 'Agregar fotos de avance' }).click();
  const sheet = page.getByRole('dialog', { name: 'Fotos de avance' });
  await sheet.getByLabel('Elegir fotos').setInputFiles([1, 2].map((one) => ({ name: `foto-${one}.png`, mimeType: 'image/png', buffer: png })));
  await expect(sheet.getByRole('img', { name: 'Foto 2' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Subir', exact: true }).click();
  await expect(sheet.getByText('Algo falló de nuestro lado.')).toBeVisible();
  await expect(sheet.getByRole('img')).toHaveCount(1);
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await sheet.getByRole('button', { name: 'Subir', exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('img', { name: 'Foto de avance 2' })).toBeVisible();
  expect(asked).toHaveLength(3);
  expect(asked[1]!.id).toBe(asked[2]!.id);
  expect(asked[0]).toMatchObject({ estimate_id: 'e1', type: 'image/jpeg' });
});
