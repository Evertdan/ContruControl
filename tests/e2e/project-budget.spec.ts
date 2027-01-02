import { expect, type Page, test } from '@playwright/test';
import { legible as violations } from './legible';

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

test('the budget shows what was spent and ordered by line, and opens the latest costs of one', async ({ page, isMobile }) => {
  await enter(page);
  const latest = [
    { id: 'a', source_type: 'transaction', transaction_id: 'a', description: 'Renta de retroexcavadora', occurred_on: '2026-01-26', amount_cents: 24_350_00, status: 'pending' },
    { id: 'b', source_type: 'transaction', transaction_id: 'paid', description: 'Colado', occurred_on: '2026-01-18', amount_cents: 500_00, status: 'approved' },
    { id: 'c', source_type: 'payroll_item', transaction_id: null, description: null, occurred_on: '2026-01-17', amount_cents: 17_500_00, status: 'approved' },
    { id: 'd', source_type: 'equipment_event', transaction_id: null, description: null, occurred_on: '2026-01-16', amount_cents: 625_00, status: 'approved' },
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
  for (const text of ['Mano de obra', 'Uso de equipo']) await expect(page.getByText(text, { exact: true })).toBeVisible();
  for (const text of ['Presupuestado', 'Disponible']) await expect(page.locator('dt', { hasText: text })).toBeVisible();
  // An expense opens its movement, also once it is spent; its row has an icon and a chevron.
  await expect(page.getByRole('link', { name: /Colado/ })).toHaveAttribute('href', '/finanzas/paid');
  await expect(page.getByRole('link', { name: /Renta de retroexcavadora/ })).toHaveAttribute('href', '/finanzas/a');
  await expect(page.getByRole('link', { name: /Colado/ }).locator('svg')).toHaveCount(2);
  await expect(page.getByRole('link', { name: /Mano de obra|Uso de equipo/ })).toHaveCount(0);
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

test('the budget is changed with one reason, and what fails says in which line', async ({ page, isMobile }) => {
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
  await expect(save).toHaveCount(1);
  await expect(save).toBeDisabled();
  // One title to see; the table keeps its own name for the screen reader.
  await expect(page.getByRole('heading', { name: 'Partidas', exact: true })).toBeVisible();
  await expect(page.locator('caption', { hasText: 'Partidas del presupuesto' })).toHaveCSS('clip-path', 'inset(50%)');
  if (!isMobile) await expect(page.getByRole('table', { name: 'Partidas del presupuesto' })).toBeVisible();
  if (!isMobile) await expect(page.getByRole('link', { name: 'Cancelar' })).toHaveAttribute('href', `/proyectos/${id}/presupuesto`);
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

test('concepts are added, edited and removed, and a file is reviewed before importing it', async ({ page, isMobile }) => {
  await enter(page);
  await page.route('**/api/projects/*/budget-report*', (route) => route.fulfill({ json: route.request().url().includes('line=') ? { project: report.project, line: foundations, latest: [] } : report }));
  const footing = { id: '50000000-0000-4000-8000-000000000001', version: 4, budget_category_id: base, name: 'Zapata corrida', unit: 'm³', quantity: '25', unit_cost_cents: 2_800_00, unit_price_cents: 3_500_00, total_cost_cents: 70_000_00, total_price_cents: 87_500_00 };
  const sent: unknown[] = [];
  await page.route('**/api/projects/*/budget-items?*', (route) => route.fulfill({ json: { data: sent.includes('DELETE 4') ? [] : [footing], next_cursor: null } }));
  await page.route('**/api/projects/*/budget-items', (route) => { sent.push(route.request().postDataJSON()); return route.fulfill({ status: 201, json: footing }); });
  await page.route('**/api/projects/*/budget-items/*', (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'DELETE') { sent.push(`DELETE ${url.searchParams.get('version')}`); return route.fulfill({ status: 204 }); }
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: footing });
  });
  await page.route('**/api/projects/*/budget-items/import*', (route) => {
    const isCheck = new URL(route.request().url()).searchParams.get('dry_run') === 'true';
    return route.fulfill({ json: { rows: 3, valid: 2, imported: isCheck ? 0 : 2, new_categories: ['Acabados'], cost_cents: 1, problems: [{ row: 3, name: 'Losa', problem: 'Ya existe' }] } });
  });
  await page.goto(`/proyectos/${id}/presupuesto`);
  const add = page.getByRole('button', { name: 'Agregar concepto' });
  const lines = isMobile ? page.getByRole('list', { name: 'Partidas' }) : page.getByRole('table', { name: 'Presupuesto por partida' });
  await expect(lines).toBeVisible();
  // Below the list on a phone, above the table on a desktop.
  expect((await add.boundingBox())!.y > (await lines.boundingBox())!.y).toBe(isMobile);
  await add.click();
  await page.getByLabel('Partida', { exact: true }).selectOption('Cimentación');
  await page.getByLabel('Concepto', { exact: true }).fill('Excavación');
  await page.getByLabel('Unidad').fill('m³');
  await page.getByLabel('Cantidad').fill('40,5');
  await page.getByLabel('Costo unitario').fill('200');
  await page.getByLabel('Precio unitario').fill('250.00');
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Agregamos Excavación al presupuesto.')).toBeVisible();
  expect(sent.pop()).toEqual({ id: expect.any(String), budget_category_id: base, name: 'Excavación', unit: 'm³', quantity: '40.5', unit_cost_cents: 200_00, unit_price_cents: 250_00 });

  await page.getByRole('button', { name: 'Importar Excel' }).click();
  await page.locator('input[type=file]').setInputFiles({ name: 'presupuesto.csv', mimeType: 'text/csv', buffer: Buffer.from('algo') });
  await page.getByRole('button', { name: 'Revisar' }).click();
  await expect(page.getByText('Partidas nuevas: Acabados.')).toBeVisible();
  await page.getByRole('button', { name: 'Importar 2' }).click();
  await expect(page.getByText('Importamos 2 conceptos. Quedó 1 fila sin importar.')).toBeVisible();

  await page.goto(`/proyectos/${id}/presupuesto/${base}`);
  await page.getByRole('button', { name: /Zapata corrida/ }).click();
  await expect(page.getByLabel('Cantidad')).toHaveValue('25');
  await page.getByLabel('Cantidad').fill('30');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Guardamos los cambios de Zapata corrida.')).toBeVisible();
  expect(sent.pop()).toEqual({ version: 4, budget_category_id: base, name: 'Zapata corrida', unit: 'm³', quantity: '30', unit_cost_cents: 2_800_00, unit_price_cents: 3_500_00 });
  await page.getByRole('button', { name: /Zapata corrida/ }).click();
  await page.getByRole('button', { name: 'Quitar concepto' }).click();
  await page.getByRole('button', { name: 'Sí, quitarlo' }).click();
  await expect(page.getByText('Aún no hay conceptos en esta partida.')).toBeVisible();
});
