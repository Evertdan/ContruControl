import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const garcia = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García', client_name: 'Familia García', location: 'Pachuca', status: 'active', physical_progress: '0.38', financial_progress: '0.5', contract_cents: 531_250_00, estimated_profit_cents: 106_250_00 };
const nave = { ...garcia, id: '30000000-0000-4000-8000-000000000002', name: 'Nave Sur', client_name: 'Logística del Norte', location: 'Tula', status: 'suspended', physical_progress: null, financial_progress: '1.2', contract_cents: 640_000_00, estimated_profit_cents: 96_000_00 };
const counts = { active: 3, suspended: 1, completed: 0, cancelled: 0 };

async function enter(page: Page, role = 'manager') {
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
}
const seen = (page: Page, text: string) => page.getByText(text, { exact: true }).filter({ visible: true });
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

test('the list shows how each project goes, and is searched, filtered and sorted', async ({ page, isMobile }) => {
  await enter(page);
  const asked: string[] = [];
  await page.route('**/api/clients?*', (route) => route.fulfill({ json: { data: [{ id: '10000000-0000-4000-8000-000000000001', name: 'Familia García' }], next_cursor: null } }));
  await page.route('**/api/projects?*', (route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(query.toString());
    return route.fulfill({ json: { data: query.get('q') ? [] : query.get('status') === 'suspended' ? [nave] : [garcia, nave], next_cursor: null, counts } });
  });
  await page.goto('/proyectos');
  await expect(page.getByRole('link', { name: 'Casa García' })).toBeVisible();
  await expect(seen(page, '3 activas · 1 suspendida')).toBeVisible();
  await expect(seen(page, '38%')).toBeVisible();
  await expect(seen(page, '120%')).toBeVisible();
  await expect(page.getByText(/Sin presupuesto/).filter({ visible: true })).toBeVisible();
  if (!isMobile) await expect(seen(page, '$106,250.00')).toBeVisible();
  expect(await violations(page)).toEqual([]);

  await page.getByRole('button', { name: 'Suspendidas' }).click();
  await expect(page.getByRole('link', { name: 'Casa García' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Filtrar (1)' }).click();
  await page.getByLabel('Cliente', { exact: true }).selectOption('Familia García');
  await page.getByLabel('Ordenar por').selectOption('Avance');
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Ver obras' }).click();
  await expect.poll(() => asked.at(-1)).toBe('status=suspended&client_id=10000000-0000-4000-8000-000000000001&order=progress');
  await page.getByRole('searchbox').fill('nadie');
  await expect(page.getByText('Ninguna obra coincide')).toBeVisible();
});

test('a resident sees the assigned projects without money', async ({ page }) => {
  await enter(page, 'resident');
  const { id, name, client_name, location, status } = garcia;
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [{ id, name, client_name, location, status }], next_cursor: null, counts: { ...counts, active: 1, suspended: 0 } } }));
  await page.goto('/proyectos');
  await expect(page.getByRole('link', { name: 'Casa García' })).toBeVisible();
  await expect(seen(page, '1 activa')).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await expect(page.getByText('$')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Nueva obra' })).toHaveCount(0);
});

test('without projects, or without a signal, it says what to do', async ({ page }) => {
  await enter(page);
  let isDown = true;
  await page.route('**/api/projects?*', (route) => (isDown ? route.abort() : route.fulfill({ json: { data: [], next_cursor: null, counts: { ...counts, active: 0, suspended: 0 } } })));
  await page.goto('/proyectos');
  await expect(page.getByText('No pudimos cargar tus obras')).toBeVisible();
  isDown = false;
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByText('Aún no tienes obras')).toBeVisible();
});
