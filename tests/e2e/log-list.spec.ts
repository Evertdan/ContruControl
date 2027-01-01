import { expect, type Page, test } from '@playwright/test';
import { givesFocusBack, legible as violations } from './legible';

const garcia = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García', status: 'active' };
const norte = { ...garcia, id: '30000000-0000-4000-8000-000000000002', name: 'Bodega Norte' };
const log = (last: number, log_date: string, more = {}) => ({ id: `60000000-0000-4000-8000-00000000000${last}`, type: 'daily', log_date, weather: 'rainy', workers_present: 6, status: 'closed', activities: ['Instalación eléctrica'], incidents: ['Falla en bomba'], photos: 2, photo_id: null as string | null, ...more });
const logs = [log(1, '2026-01-26', { photo_id: '80000000-0000-4000-8000-000000000001' }), log(2, '2026-01-25', { status: 'draft', type: 'visit', activities: [], incidents: [], photos: 0 })];
/** A phone names a day in its row; a desktop, in the link of its table. */
const dayOf = (page: Page, isMobile: boolean, date: number) => page.getByRole('link', { name: isMobile ? new RegExp(`^${date} ene · `) : `${date} ene 2026` });

async function open(page: Page, path = '/bitacoras') {
  const server = { isOffline: false, asked: [] as URLSearchParams[] };
  const kept = { ...log(3, '2026-01-24', { status: 'draft' }), project_id: garcia.id, version: 1, entries: [{ id: 'e', kind: 'activity', description: 'Colado de cadenas', payload: {}, version: 1, author: null }] };
  await page.clock.setFixedTime(new Date('2026-01-27T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'manager', project_ids: [garcia.id, norte.id], limits: {} } } }));
  await page.route('**/api/sync/pull**', (route) => route.fulfill({ json: { changes: [['project', garcia], ['project', norte], ['daily_log', kept]].map(([type, record]) => ({ type, id: (record as { id: string }).id, operation: 'upsert', record })), next_cursor: 'c1', has_more: false, project_ids: [garcia.id, norte.id], is_first: true } }));
  await page.route(`**/api/projects/${garcia.id}`, (route) => route.fulfill({ json: garcia }));
  await page.route('**/api/daily-logs?*', (route) => {
    if (server.isOffline) return route.abort();
    const query = new URL(route.request().url()).searchParams;
    server.asked.push(query);
    const data = query.get('project_id') === garcia.id ? logs.filter(({ log_date }) => log_date >= (query.get('from') ?? '') && log_date <= (query.get('to') ?? '9')) : [];
    return route.fulfill({ json: { data, next_cursor: null, is_today_missing: query.get('project_id') === garcia.id } });
  });
  await page.route('**/api/files/*', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="5" height="4"/>' }));
  await page.goto(path);
  return server;
}

test('the days of a project are listed, and a date is chosen in the calendar', async ({ page, isMobile }) => {
  await open(page);
  await expect(page.getByText(isMobile ? 'Instalación eléctrica. Falla en bomba. 6 personas, 2 fotos.' : 'Instalación eléctrica. Falla en bomba').filter({ visible: true })).toBeVisible();
  await expect(page.getByText('Falta la bitácora de hoy.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Escribir la de hoy' })).toHaveCount(1);
  await expect(page.getByText('Visita').filter({ visible: true })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await givesFocusBack(page, page.getByRole('button', { name: 'Elegir fecha' }));
  await page.getByRole('button', { name: 'Elegir fecha' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('enero de 2026')).toBeVisible();
  await expect(sheet.getByRole('button', { name: '28 ene 2026' })).toBeDisabled();
  await expect(sheet.getByRole('button', { name: 'Mes siguiente' })).toBeDisabled();
  await expect(sheet.getByRole('button', { name: '26 ene 2026, con bitácora' })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Mes anterior' }).click();
  await expect(sheet.getByText('diciembre de 2025')).toBeVisible();
  await sheet.getByRole('button', { name: 'Mes siguiente' }).click();
  await sheet.getByRole('button', { name: '25 ene 2026, con bitácora' }).click();
  await expect(dayOf(page, isMobile, 25)).toBeVisible();
  await expect(dayOf(page, isMobile, 26)).toHaveCount(0);
  // The day that is chosen is seen in the calendar.
  await page.getByRole('button', { name: '25 ene 2026', exact: true }).click();
  await expect(sheet.getByRole('button', { name: '25 ene 2026, con bitácora' })).toHaveAttribute('aria-pressed', 'true');
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Cerrar' }).click();
  await page.getByRole('button', { name: 'Ver todas' }).click();
  await expect(dayOf(page, isMobile, 26)).toBeVisible();
  await page.getByLabel('Obra').selectOption(norte.id);
  await expect(page.getByText('Esta obra aún no tiene bitácoras')).toBeVisible();
});

test('without a signal, the ones of this phone are read, and an open one goes on', async ({ page, isMobile }) => {
  const server = await open(page);
  await expect(dayOf(page, isMobile, 26)).toBeVisible();
  server.isOffline = true;
  await page.reload();
  await expect(page.getByText('Son las bitácoras que guardó este dispositivo.')).toBeVisible();
  await expect(page.getByText(/Colado de cadenas/).filter({ visible: true })).toBeVisible();
  await expect(dayOf(page, isMobile, 24)).toHaveAttribute('href', /nueva\?id=/);
});

test('a project has its own logs in a tab', async ({ page, isMobile }) => {
  await open(page, `/proyectos/${garcia.id}/bitacora`);
  await expect(page.getByRole('navigation', { name: 'Secciones de la obra' }).getByRole('link', { name: 'Bitácora' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByLabel('Obra', { exact: true })).toHaveCount(0);
  if (isMobile) await expect(dayOf(page, isMobile, 26)).toBeVisible();
  else {
    await expect(page.getByRole('heading', { name: '26 ene 2026 · Lluvia' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver bitácora del 26 ene 2026' })).toHaveText('Ver bitácora');
    await expect(page.locator('img[src$="000000000001?size=thumbnail"]')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Todas las bitácoras' })).toHaveAttribute('href', '/bitacoras');
    await page.getByRole('button', { name: 'Cambiar estado' }).click();
    await expect(page.getByRole('dialog', { name: 'Cambiar estado' })).toBeVisible();
  }
  expect(await violations(page)).toEqual([]);
});
