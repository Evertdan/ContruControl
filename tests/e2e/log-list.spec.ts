import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const garcia = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García', status: 'active' };
const norte = { ...garcia, id: '30000000-0000-4000-8000-000000000002', name: 'Bodega Norte' };
const log = (last: number, log_date: string, more = {}) => ({ id: `60000000-0000-4000-8000-00000000000${last}`, type: 'daily', log_date, weather: 'rainy', workers_present: 6, status: 'closed', activities: ['Instalación eléctrica'], incidents: ['Falla en bomba'], photos: 2, ...more });
const logs = [log(1, '2026-01-26'), log(2, '2026-01-25', { status: 'draft', type: 'visit', activities: [], incidents: [], photos: 0 })];
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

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
  await page.goto(path);
  return server;
}

test('the days of a project are listed, and a date is chosen in the calendar', async ({ page }) => {
  await open(page);
  await expect(page.getByText('Instalación eléctrica. Falla en bomba')).toBeVisible();
  await expect(page.getByText('Falta la bitácora de hoy.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Escribir la de hoy' })).toHaveCount(1);
  await expect(page.getByText('Visita')).toBeVisible();
  expect(await violations(page)).toEqual([]);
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
  await expect(page.getByRole('link', { name: '25 ene 2026' })).toBeVisible();
  await expect(page.getByRole('link', { name: '26 ene 2026' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Ver todas' }).click();
  await expect(page.getByRole('link', { name: '26 ene 2026' })).toBeVisible();
  await page.getByLabel('Obra').selectOption(norte.id);
  await expect(page.getByText('Esta obra aún no tiene bitácoras')).toBeVisible();
});

test('without a signal, the ones of this phone are read, and an open one goes on', async ({ page }) => {
  const server = await open(page);
  await expect(page.getByRole('link', { name: '26 ene 2026' })).toBeVisible();
  server.isOffline = true;
  await page.reload();
  await expect(page.getByText('Son las bitácoras que guardó este dispositivo.')).toBeVisible();
  await expect(page.getByText('Colado de cadenas')).toBeVisible();
  await expect(page.getByRole('link', { name: '24 ene 2026' })).toHaveAttribute('href', /nueva\?id=/);
});

test('a project has its own logs in a tab', async ({ page }) => {
  await open(page, `/proyectos/${garcia.id}/bitacora`);
  await expect(page.getByRole('navigation', { name: 'Secciones de la obra' }).getByRole('link', { name: 'Bitácora' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('link', { name: '26 ene 2026' })).toBeVisible();
  await expect(page.getByLabel('Obra', { exact: true })).toHaveCount(0);
});
