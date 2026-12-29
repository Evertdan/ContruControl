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

test('the budget is changed with one reason, and what fails says in which line', async ({ page }) => {
  await enter(page);
  const walls = '40000000-0000-4000-8000-000000000002';
  const categories = [{ id: base, version: 2, name: 'Cimentación', budget_cents: 95_000_00 }, { id: walls, version: 5, name: 'Estructura', budget_cents: 140_000_00 }];
  const sent: [string, Record<string, unknown>][] = [];
  await page.route('**/api/projects/*/budget-report*', (route) => route.fulfill({ json: route.request().url().includes('line=') ? { project: report.project, line: foundations, latest: [] } : report }));
  await page.route('**/api/projects/*/budget-categories', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { data: categories, budget_cents: 235_000_00 } });
    sent.push(['new', route.request().postDataJSON()]);
    return route.fulfill({ status: 201, json: {} });
  });
  await page.route('**/api/projects/*/budget-categories/*', (route) => {
    const body = route.request().postDataJSON();
    const line = route.request().url().split('/').at(-1)!;
    sent.push([line, body]);
    if (typeof body.budget_cents !== 'number') return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos de la partida.', fields: { budget_cents: 'Escribe el presupuesto.' } } } });
    const saved = categories.find(({ id: one }) => one === line)!;
    Object.assign(saved, { version: saved.version + 1, budget_cents: body.budget_cents });
    return route.fulfill({ json: saved });
  });
  await page.goto(`/proyectos/${id}/presupuesto`);
  await page.getByRole('link', { name: 'Editar presupuesto' }).click();
  const save = page.getByRole('button', { name: 'Guardar cambios' }).filter({ visible: true });
  await expect(save).toBeDisabled();
  await page.getByLabel('Presupuesto de Cimentación').fill('98,500.00');
  await expect(page.getByText('Ahora: $95,000.00')).toBeVisible();
  await page.getByLabel('Presupuesto de Estructura').fill('mucho');
  await page.getByLabel('Motivo del cambio').fill('Más excavación de la prevista');
  expect(await violations(page)).toEqual([]);
  await save.click();
  await expect(page.getByText('Estructura: Revisa los datos de la partida.')).toBeVisible();
  await expect(page.getByText('Escribe el presupuesto.')).toBeVisible();
  await expect(page.getByText('Ahora: $95,000.00')).toHaveCount(0);
  await page.getByLabel('Presupuesto de Estructura').fill('150000');
  await save.click();
  await expect(page).toHaveURL(`/proyectos/${id}/presupuesto`);
  const reason = 'Más excavación de la prevista';
  expect(sent).toEqual([
    [base, { version: 2, budget_cents: 98_500_00, previous_budget_cents: 95_000_00, reason }],
    [walls, { version: 5, budget_cents: 'mucho', previous_budget_cents: 140_000_00, reason }],
    [walls, { version: 5, budget_cents: 150_000_00, previous_budget_cents: 140_000_00, reason }],
  ]);

  await page.getByRole('link', { name: 'Cimentación' }).filter({ visible: true }).click();
  await page.getByRole('button', { name: 'Ajustar presupuesto' }).click();
  await expect(page.getByLabel('Presupuesto de Cimentación')).toHaveValue('98,500.00');
  await page.getByLabel('Presupuesto de Cimentación').fill('99000');
  await page.getByLabel('Motivo del cambio').fill('Acarreo');
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Guardamos el nuevo presupuesto.')).toBeVisible();
  expect(sent.at(-1)).toEqual([base, { version: 3, budget_cents: 99_000_00, previous_budget_cents: 98_500_00, reason: 'Acarreo' }]);
});
