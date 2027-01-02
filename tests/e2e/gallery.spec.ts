import { expect, type Page, test } from '@playwright/test';
import sharp from 'sharp';
import { legible as violations } from './legible';

const garcia = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García', status: 'active', client_name: 'Familia García', location: 'Pachuca' };
const categories = [{ id: '40000000-0000-4000-8000-000000000001', name: 'Estructura' }, { id: '40000000-0000-4000-8000-000000000002', name: 'Muros' }];
const photo = (last: number, day: string, more = {}) => ({ id: `80000000-0000-4000-8000-00000000000${last}`, description: null, place: null, latitude: null, longitude: null, budget_category_id: null, category: null, day, taken_at: null, author: 'Luis Hernández', width: 5, height: 4, daily_log_id: null, ...more });
const losa = photo(1, '2026-01-25', { description: 'Cimbra de losa', place: 'Segundo nivel', budget_category_id: categories[0]!.id, category: 'Estructura', taken_at: '2026-01-25T22:10:00Z', daily_log_id: '60000000-0000-4000-8000-000000000001', latitude: 20.1, longitude: -98.7 });
const photos = [photo(2, '2026-01-26'), losa];

async function open(page: Page, role = 'resident') {
  const server = { status: 200, asked: [] as URLSearchParams[] };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [garcia.id], limits: {} } } }));
  await page.route('**/api/sync/pull**', (route) => route.fulfill({ json: { changes: [], next_cursor: 'c1', has_more: false, project_ids: [garcia.id], is_first: true } }));
  await page.route(`**/api/projects/${garcia.id}`, (route) => route.fulfill({ json: garcia }));
  await page.route('**/api/files/*', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="400"/>' }));
  await page.route(`**/api/projects/${garcia.id}/photos?*`, (route) => {
    const query = new URL(route.request().url()).searchParams;
    server.asked.push(query);
    if (server.status !== 200) return route.fulfill({ status: server.status, json: {} });
    const line = query.get('budget_category_id');
    const data = photos.filter((one) => (!line || one.budget_category_id === line) && one.day >= (query.get('from') ?? '') && one.day <= (query.get('to') ?? '9'));
    return route.fulfill({ json: { data, next_cursor: null, categories } });
  });
  await page.goto(`/proyectos/${garcia.id}/fotos`);
  return server;
}

test('the photos of a project are filtered by budget line and date', async ({ page }) => {
  const server = await open(page);
  await expect(page.getByRole('heading', { name: '26 ene 2026' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cimbra de losa' })).toBeVisible();
  const count = page.getByText('Casa García · Familia García · Pachuca · 2 fotos').filter({ visible: true });
  await expect(count).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Estructura', exact: true }).click();
  await expect(page.getByRole('heading', { name: '26 ene 2026' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cimbra de losa' })).toBeVisible();
  await expect(count).toHaveCount(0);
  await page.getByLabel('Desde').fill('2026-01-26');
  await expect(page.getByText('Ninguna foto coincide')).toBeVisible();
  expect(Object.fromEntries(server.asked.at(-1)!)).toEqual({ budget_category_id: categories[0]!.id, from: '2026-01-26' });
  await page.getByRole('button', { name: 'Todas' }).click();
  await expect(page.getByRole('button', { name: 'Foto sin descripción' })).toBeVisible();
  server.status = 500;
  await page.getByLabel('Hasta').fill('2026-01-27');
  await expect(page.getByText('No pudimos cargar las fotos')).toBeVisible();
});

test('a photo says when, who, where and which log', async ({ page, isMobile }) => {
  await page.addInitScript(() => {
    const shared: string[] = [];
    Object.assign(window, { shared });
    Object.assign(navigator, { canShare: () => true, share: async ({ files }: { files: File[] }) => { shared.push(files[0]!.name); } });
  });
  await open(page);
  await page.getByRole('button', { name: 'Cimbra de losa' }).click();
  const sheet = page.getByRole('dialog', { name: 'Cimbra de losa' });
  for (const text of ['Estructura', 'Luis Hernández', 'Segundo nivel']) await expect(sheet.getByText(text, { exact: true })).toBeVisible();
  await expect(sheet.getByText(/^25 ene 2026, \d\d:10$/)).toBeVisible();
  await expect(sheet.getByRole('link', { name: 'Ver la bitácora de ese día' })).toHaveAttribute('href', `/bitacoras/${losa.daily_log_id}`);
  await expect(sheet.getByRole('link', { name: 'Descargar' })).toHaveAttribute('href', `/api/files/${losa.id}?download=true`);
  expect(await violations(page)).toEqual([]);
  // A phone shares first. A desktop only downloads.
  const [save, share] = [sheet.getByRole('link', { name: 'Descargar' }), sheet.getByRole('button', { name: 'Compartir' })];
  await expect(save).toHaveClass(isMobile ? /cc-btn--secondary/ : /cc-btn--primary/);
  if (!isMobile) return expect(share).toHaveCount(0);
  await expect(share).toHaveClass(/cc-btn--primary/);
  const [left, right] = await Promise.all([save.boundingBox(), share.boundingBox()]);
  expect(right!.y).toBe(left!.y);
  expect(right!.x).toBeGreaterThan(left!.x);
  await share.click();
  expect(await page.evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual(['Cimbra de losa 2026-01-25.jpg']);
});

test('where nothing can be shared, a photo is downloaded', async ({ page }) => {
  await page.addInitScript(() => Object.assign(navigator, { share: undefined, canShare: undefined }));
  await open(page);
  await page.getByRole('button', { name: 'Cimbra de losa' }).click();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Descargar' })).toHaveClass(/cc-btn--primary/);
  await expect(page.getByRole('button', { name: 'Compartir' })).toHaveCount(0);
});

test('photos of the gallery of the phone are uploaded with what they show', async ({ page }) => {
  const asked: Record<string, unknown>[] = [];
  await open(page);
  await page.route('**/api/files', (route) => { asked.push(route.request().postDataJSON()); return route.fulfill({ status: 201, json: { upload: null } }); });
  await page.getByRole('button', { name: 'Subir fotos' }).filter({ visible: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Subir fotos' });
  await sheet.getByRole('button', { name: 'Subir' }).click();
  await expect(sheet.getByText('Elige al menos una foto.')).toBeVisible();
  const buffer = await sharp({ create: { width: 50, height: 40, channels: 3, background: 'orange' } }).jpeg().toBuffer();
  await sheet.getByLabel('Elegir fotos').setInputFiles([1, 2].map((one) => ({ name: `IMG_${one}.jpg`, mimeType: 'image/jpeg', buffer })));
  await expect(sheet.getByRole('img', { name: 'Foto 2' })).toBeVisible();
  await sheet.getByLabel('Descripción').fill('Muro norte');
  await sheet.getByLabel('Partida').selectOption('Muros');
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Subir' }).click();
  await expect(page.getByText('2 fotos guardadas en este dispositivo.')).toBeVisible();
  await expect.poll(() => asked.length).toBe(2);
  expect(asked[0]).toMatchObject({ project_id: garcia.id, description: 'Muro norte', budget_category_id: categories[1]!.id });
});

test('the desktop changes the status of the project from its photos', async ({ page, isMobile }) => {
  await open(page, 'manager');
  await expect(page.getByRole('button', { name: 'Cimbra de losa' })).toBeVisible();
  if (isMobile) return;
  await page.getByRole('button', { name: 'Cambiar estado' }).click();
  await expect(page.getByRole('dialog', { name: 'Cambiar estado' })).toBeVisible();
});
