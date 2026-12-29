import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const id = '30000000-0000-4000-8000-000000000001';
const base = '40000000-0000-4000-8000-000000000001';
const line = (name: string, budget_cents: number, spent_cents: number, committed_cents: number, status: string, lineId: string | null = null) => ({ id: lineId, name, budget_cents, spent_cents, committed_cents, available_cents: budget_cents - spent_cents - committed_cents, status });
const foundations = line('Cimentación', 95_000_00, 98_500_00, 0, 'over', base);
const { name: _, id: __, status: ___, ...totals } = line('', 235_000_00, 160_500_00, 38_000_00, 'on_track');
const report = { project: { id, name: 'Casa García' }, lines: [foundations, line('Estructura', 140_000_00, 62_000_00, 38_000_00, 'on_track', '40000000-0000-4000-8000-000000000002'), line('Sin partida', 0, 0, 0, 'not_started')], totals };

async function enter(page: Page, role = 'manager') {
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [id], limits: {} } } }));
}
const seen = (page: Page, text: string) => page.getByText(text, { exact: true }).filter({ visible: true });
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id: rule }) => rule);

test('the budget shows what was spent and ordered by line, and opens the latest costs of one', async ({ page, isMobile }) => {
  await enter(page);
  const latest = [
    { id: 'a', description: 'Renta de retroexcavadora', occurred_on: '2026-01-26', amount_cents: 24_350_00, status: 'pending' },
    { id: 'b', description: null, occurred_on: '2026-01-17', amount_cents: 17_500_00, status: 'approved' },
  ];
  await page.route('**/api/projects/*/budget-report*', (route) => route.fulfill({ json: route.request().url().includes('line=') ? { project: report.project, line: foundations, latest } : report }));
  await page.goto(`/proyectos/${id}/presupuesto`);
  await expect(page.getByRole('link', { name: 'Presupuesto', exact: true })).toHaveAttribute('aria-current', 'page');
  for (const text of ['Excedida', 'En orden', '-$3,500.00', '$36,500.00']) await expect(seen(page, text)).toBeVisible();
  if (isMobile) await expect(seen(page, '$198,500.00')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('link', { name: 'Cimentación' }).filter({ visible: true }).click();
  await expect(page).toHaveURL(`/proyectos/${id}/presupuesto/${base}`);
  await expect(page.getByText('Excede su presupuesto por $3,500.00.')).toBeVisible();
  await expect(page.getByText(/por autorizar/)).toBeVisible();
  await expect(page.getByText('Costo de la obra')).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('an empty budget, a lost signal and a resident are told apart', async ({ page }) => {
  await enter(page);
  let answer: 'offline' | 'empty' = 'offline';
  await page.route('**/api/projects/*/budget-report', (route) => (answer === 'offline' ? route.abort() : route.fulfill({ json: { ...report, lines: [line('Sin partida', 0, 0, 0, 'not_started')] } })));
  await page.goto(`/proyectos/${id}/presupuesto`);
  await expect(page.getByText('No pudimos cargar el presupuesto')).toBeVisible();
  answer = 'empty';
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByText('Esta obra no tiene presupuesto')).toBeVisible();
  await enter(page, 'resident');
  await page.reload();
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByText('Esta obra no tiene presupuesto')).toHaveCount(0);
});
