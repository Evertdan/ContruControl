import { expect, type Locator, type Page, test } from '@playwright/test';
import { legible } from './legible';

const one = (last: number, status: string, more = {}) => ({ id: `e${last}`, version: 1, folio: `EST-2026-000${last}`, status, project_id: 'p1', project_name: 'Casa García', client_name: 'Familia García', issue_date: '2026-01-22', due_date: '2026-01-29', total_cents: 30_044_00, is_overdue: false, ...more });
const all = [one(4, 'sent', { project_name: 'Bodega Norte' }), one(3, 'approved'), one(2, 'approved', { is_overdue: true, due_date: '2026-01-20' }), one(1, 'draft', { folio: null })];
const seen = (page: Page, text: string | RegExp) => page.getByText(text, typeof text === 'string' ? { exact: true } : {}).filter({ visible: true });

/** What a badge is wider than what it says: only its own padding. */
const slack = (badge: Locator) => badge.evaluate((one) => {
  const words = document.createRange();
  words.selectNodeContents(one);
  return one.getBoundingClientRect().width - words.getBoundingClientRect().width;
});

async function open(page: Page, path: string, { rows = all as object[], role = 'accountant' } = {}) {
  const asked: URLSearchParams[] = [];
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route('**/api/projects/p1', (route) => route.fulfill({ json: { id: 'p1', name: 'Casa García', client_name: 'Familia García', status: 'active', location: 'Pachuca' } }));
  await page.route('**/api/estimates?*', (route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(query);
    return route.fulfill({ json: { data: query.get('status') === 'paid' ? [] : rows, next_cursor: null, counts: { draft: 1, sent: 1, approved: 2, rejected: 0, paid: 0, cancelled: 0 }, this_month: 7 } });
  });
  await page.goto(path);
  return asked;
}

test('the estimates say what is left to sign and to collect', async ({ page }) => {
  const asked = await open(page, '/estimaciones');
  await expect(seen(page, 'EST-2026-0003')).toBeVisible();
  await expect(seen(page, 'Vencida')).toBeVisible();
  await expect(seen(page, 'Sin folio')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Por cobrar (2)' })).toBeVisible();
  // The accountant collects them, but does not make them.
  await expect(page.getByRole('link', { name: 'Nueva estimación' })).toHaveCount(0);
  expect(await legible(page)).toEqual([]);
  await page.getByRole('button', { name: 'Pagadas' }).click();
  await expect(page.getByText('Ninguna estimación coincide')).toBeVisible();
  await page.getByLabel('Buscar por folio, obra o cliente').fill('norte');
  await expect.poll(() => asked.at(-1)!.get('q')).toBe('norte');
});

test('under the title, how many there are this month stays while the list is filtered', async ({ page }) => {
  await open(page, '/estimaciones');
  await expect(seen(page, '7 este mes')).toBeVisible();
  await page.getByRole('button', { name: 'Pagadas' }).click();
  await expect(page.getByText('Ninguna estimación coincide')).toBeVisible();
  await expect(seen(page, '7 este mes')).toBeVisible();
});

test('each one of the list keeps its state and its date', async ({ page, isMobile }) => {
  await open(page, '/estimaciones');
  await expect(page.getByRole('main').locator('.cc-badge').filter({ visible: true })).toHaveText(['Por firmar', 'Por cobrar', 'Vencida', 'Borrador']);
  if (isMobile) for (const text of ['Casa García · vence el 29 ene 2026', 'Casa García · venció el 20 ene 2026', 'Bodega Norte · 22 ene 2026']) await expect(seen(page, text)).toBeVisible();
  else await expect(page.getByRole('row').nth(3)).toContainText('20 ene 2026Vencida');
});

test('a project has its own, and a resident sees them without amounts', async ({ page, isMobile }) => {
  const asked = await open(page, '/proyectos/p1/estimaciones', { role: 'resident', rows: all.map(({ total_cents: _, ...rest }) => rest) });
  await expect(page.getByRole('navigation', { name: 'Secciones de la obra' }).getByRole('link', { name: 'Estimaciones' })).toHaveAttribute('aria-current', 'page');
  await expect(seen(page, 'EST-2026-0003')).toBeVisible();
  expect(asked[0]!.get('project_id')).toBe('p1');
  await expect(page.getByText(/\$/)).toHaveCount(0);
  if (isMobile) {
    const [row, first, last] = await Promise.all(['a', 'a > .cc-list__icon', 'a > svg:last-child'].map((part) => page.getByRole('list', { name: 'Estimaciones' }).locator(part).first().boundingBox()));
    expect(first!.x - row!.x, 'the icon opens the row').toBeLessThan(24);
    expect(row!.x + row!.width - last!.x - last!.width, 'the arrow closes it').toBeLessThan(24);
    expect(await slack(page.getByRole('list', { name: 'Estimaciones' }).locator('.cc-badge').first()), 'as wide as its words').toBeLessThan(30);
  }
  await expect(page.getByRole('link', { name: 'Nueva estimación' })).toHaveAttribute('href', '/estimaciones/nueva?obra=p1');
});
