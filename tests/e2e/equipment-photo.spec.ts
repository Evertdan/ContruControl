import { expect, type Page, test } from '@playwright/test';
import { legible as violations } from './legible';

const digger = {
  id: 'q1', version: 4, archived_at: null, name: 'Retroexcavadora', kind: 'machinery', ownership: 'owned', status: 'active', meter_unit: 'hours', meter_value: '2500', next_maintenance_meter: '3000', monthly_hours: '160', maintenance_interval: '500', fuel_liters_per_hour: '7',
  operator_employee_id: null, operator: null, project_id: 'p1', project: 'Casa García', failures: [],
};
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function open(page: Page, { role = 'manager', photos = [] as { id: string; status: string }[], more = {} } = {}) {
  const server = { photos, sent: [] as { method: string; path: string; body: Record<string, unknown> }[], fails: false, isOffline: false };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route(/\/api\/equipment/, (route) => {
    const request = route.request();
    if (request.url().includes('/events')) return route.fulfill({ json: { data: [], next_cursor: null } });
    if (request.method() === 'PATCH') {
      const body = request.postDataJSON();
      server.sent.push({ method: 'PATCH', path: new URL(request.url()).pathname, body });
      if (server.fails) return route.fulfill({ status: 403, json: { error: { code: 'FORBIDDEN', message: 'Tu rol no permite hacer esto.' } } });
      server.photos = server.photos.filter(({ id }) => id !== body.removed_photo_id);
    }
    return route.fulfill({ json: { ...digger, photos: server.photos, ...more } });
  });
  await page.route('**/api/files**', (route) => {
    if (server.isOffline) return route.abort(); // what is answered here does not need the network
    const body = route.request().postDataJSON();
    server.sent.push({ method: 'POST', path: '/api/files', body });
    if (server.fails) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'La imagen está dañada.' } } });
    server.photos = [...server.photos, { id: body.id, status: 'ready' }];
    return route.fulfill({ status: 201, json: { upload: null } });
  });
  await page.route('**/api/files/*', (route) => route.fulfill({ contentType: 'image/png', body: pixel }));
  await page.goto('/equipos/q1');
  return server;
}
const choose = (page: Page) => page.locator('input[type=file]').last().setInputFiles({ name: 'retro.png', mimeType: 'image/png', buffer: pixel });

test('the photo of a machine is added and seen, and can be removed', async ({ page, isMobile }) => {
  const server = await open(page);
  const photos = page.getByRole('region', { name: 'Fotos de Retroexcavadora' });
  await expect(photos).toBeVisible();
  await expect(page.getByRole('img', { name: 'Foto de Retroexcavadora' })).toHaveCount(0);
  await choose(page);
  await page.getByRole('button', { name: 'Subir fotos' }).click();
  await expect(photos.getByRole('img', { name: 'Retroexcavadora, foto 1' })).toBeVisible();
  expect(server.sent[0]!.body).toMatchObject({ equipment_id: 'q1', type: 'image/jpeg' });
  const id = server.sent[0]!.body.id;
  // A phone opens with it, as it was designed.
  const cover = page.getByRole('img', { name: 'Foto de Retroexcavadora' });
  if (isMobile) {
    await expect(cover).toHaveAttribute('src', `/api/files/${id}`);
    expect((await cover.boundingBox())!.y).toBeLessThan((await page.getByRole('heading', { name: 'Próximo mantenimiento' }).boundingBox())!.y);
  } else await expect(cover).toBeHidden();
  expect(await violations(page)).toEqual([]);

  await photos.getByRole('button', { name: 'Quitar foto 1' }).click();
  const dialog = page.getByRole('dialog', { name: 'Quitar foto' });
  expect(await violations(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'Quitar', exact: true }).click();
  await expect(photos.getByRole('img')).toHaveCount(0);
  await expect(dialog).toBeHidden();
  expect(server.sent[1]).toEqual({ method: 'PATCH', path: '/api/equipment/q1', body: { removed_photo_id: id } });
});

test('a photo that does not arrive says why, and is sent again with the same id', async ({ page, context }) => {
  const server = await open(page);
  server.fails = true;
  await choose(page);
  const send = page.getByRole('button', { name: 'Subir fotos' });
  await send.click();
  await expect(page.getByText('La imagen está dañada.')).toBeVisible();
  server.isOffline = true;
  await context.setOffline(true);
  await send.click();
  await expect(page.getByText('Sin conexión. Conéctate a internet e intenta de nuevo.')).toBeVisible();
  await context.setOffline(false);
  [server.isOffline, server.fails] = [false, false];
  await send.click();
  await expect(page.getByRole('img', { name: 'Retroexcavadora, foto 1' })).toBeVisible();
  expect(new Set(server.sent.map(({ body }) => body.id)).size).toBe(1);
});

test('a photo that could not be removed stays, and says why', async ({ page }) => {
  const server = await open(page, { photos: [{ id: 'f1', status: 'ready' }] });
  server.fails = true;
  await page.getByRole('button', { name: 'Quitar foto 1' }).click();
  await page.getByRole('dialog', { name: 'Quitar foto' }).getByRole('button', { name: 'Quitar', exact: true }).click();
  await expect(page.getByText('Tu rol no permite hacer esto.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Retroexcavadora, foto 1' })).toBeVisible();
});

test('who does not edit machines only sees the photo, and without one nothing changes', async ({ page }) => {
  await open(page, { role: 'resident', photos: [{ id: 'f1', status: 'ready' }, { id: 'f2', status: 'pending' }] });
  const photos = page.getByRole('region', { name: 'Fotos de Retroexcavadora' });
  await expect(photos.getByRole('img')).toHaveCount(1);
  await expect(photos.getByRole('button')).toHaveCount(0);
  await expect(page.locator('input[type=file]')).toHaveCount(0);
  await page.unrouteAll();
  await open(page, { role: 'resident' });
  await expect(page.getByRole('heading', { name: 'Historial' })).toBeVisible();
  await expect(photos).toHaveCount(0);
});

test('an archived machine keeps its photo but offers no change', async ({ page }) => {
  await open(page, { photos: [{ id: 'f1', status: 'ready' }], more: { archived_at: '2026-01-20T10:00:00Z' } });
  const photos = page.getByRole('region', { name: 'Fotos de Retroexcavadora' });
  await expect(photos.getByRole('img')).toHaveCount(1);
  await expect(photos.getByRole('button')).toHaveCount(0);
  await expect(page.locator('input[type=file]')).toHaveCount(0);
});
