import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const sent = { id: '40000000-0000-4000-8000-000000000001', folio: 'COT-2026-0025', client_name: 'Familia García', project_name: 'Casa residencial', status: 'sent', issued_on: '2026-01-27', total_cents: 616_250_00 };
const draft = { ...sent, id: '40000000-0000-4000-8000-000000000002', folio: null, client_name: null, project_name: 'Barda', status: 'draft', issued_on: null, total_cents: 48_720_00 };
const totals = { waiting: { count: 1, total_cents: 616_250_00 }, accepted_this_month: { count: 0, total_cents: 0 }, draft: { count: 1, total_cents: 48_720_00 } };

async function open(page: Page, role: string, answer: (query: URLSearchParams) => object[]) {
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route(/\/api\/quotes\?/, (route) => route.fulfill({ json: { data: answer(new URL(route.request().url()).searchParams), next_cursor: null, totals } }));
  await page.goto('/cotizaciones');
}
const seen = (page: Page, text: string) => page.getByText(text).filter({ visible: true }).first();
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

test('the quotes are found by state and by text, with what waits for an answer', async ({ page }) => {
  await open(page, 'manager', (query) => [sent, draft].filter((one) => (!query.get('status') || one.status === query.get('status')) && one.project_name.includes(query.get('q') ?? '')));
  await expect(seen(page, 'COT-2026-0025')).toBeVisible();
  await expect(seen(page, 'Sin folio')).toBeVisible();
  await expect(page.getByText('Esperan respuesta')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Borrador' }).click();
  await expect(seen(page, 'Sin folio')).toBeVisible();
  await expect(page.getByText('COT-2026-0025')).toHaveCount(0);
  await page.getByLabel('Buscar por folio, cliente u obra').fill('Casa');
  await expect(page.getByText('Ninguna cotización coincide')).toBeVisible();
});

test('without quotes it invites to make one, and who cannot quote only reads', async ({ page }) => {
  await open(page, 'accountant', () => []);
  await expect(page.getByText('Aún no tienes cotizaciones')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nueva cotización' })).toHaveCount(0);
});
