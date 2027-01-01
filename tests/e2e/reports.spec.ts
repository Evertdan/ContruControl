import { expect, type Page, test } from '@playwright/test';
import { exportSays } from './exported';
import { givesFocusBack, legible } from './legible';

const report = {
  from: '2026-01-01', to: '2026-01-31', cash_in_cents: 485_000_00, cash_out_cents: 312_000_00, flow_cents: 173_000_00, advances_cents: 200_000_00,
  collected: [{ category: 'estimate', total_cents: 280_000_00 }, { category: 'advance', total_cents: 200_000_00 }, { category: 'other', total_cents: 5_000_00 }],
  spent: [{ category: 'materials', total_cents: 165_000_00 }, { category: 'labor', total_cents: 147_000_00 }],
  projects: [{ id: 'p1', name: 'Casa García', contract_cents: 531_250_00, cost_cents: 425_000_00, estimated_profit_cents: 106_250_00, margin: '0.2000' }, { id: 'p2', name: 'Nave Sur', contract_cents: 640_000_00, cost_cents: null, estimated_profit_cents: null, margin: null }],
};

async function open(page: Page, path: string, role = 'accountant') {
  const asked: Record<string, string>[] = [];
  const printed: unknown[] = [];
  await page.clock.setFixedTime(new Date('2026-01-27T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [{ id: 'p1', name: 'Casa García' }], next_cursor: null } }));
  await page.route('**/api/reports/flow?*', (route) => {
    const query = Object.fromEntries(new URL(route.request().url()).searchParams);
    asked.push(query);
    return route.fulfill({ json: query.from === '2025-12-01' ? { ...report, cash_in_cents: 0, cash_out_cents: 0, flow_cents: 0, advances_cents: 0, collected: [], spent: [] } : report });
  });
  await page.route('**/api/reports', (route) => { printed.push(route.request().postDataJSON()); return route.fulfill({ json: { url: '/brand/app-icon-192.png' } }); });
  await page.route('**/api/reports/clients', (route) => route.fulfill({ json: { data: [{ id: 'c1', name: 'Familia García', projects: 1, contract_cents: 616_250_00, collected_cents: 300_000_00, pending_cents: 25_000_00 }] } }));
  await page.route('**/api/projects/p1/summary', (route) => route.fulfill({ json: { id: 'p1', physical_progress: '0.3800', financial_progress: '0.5000' } }));
  await page.route('**/api/projects/p1/photos?*', (route) => route.fulfill({ json: { data: [{ id: 'f1' }, { id: 'f2' }], next_cursor: null, categories: [] } }));
  await page.route('**/api/settings/organization', (route) => route.fulfill({ json: { logo_file_id: 'logo' } }));
  await page.route('**/api/files/*', (route) => route.fulfill({ path: 'public/brand/app-icon-192.png' }));
  await page.goto(path);
  return { asked, printed };
}

test('the flow says where the money came from and went, and never calls it profit', async ({ page }) => {
  const { asked, printed } = await open(page, '/reportes');
  await page.getByRole('link', { name: /Flujo del periodo/ }).click();
  await expect(page.getByText('$173,000.00')).toBeVisible();
  await expect(page.getByText('No es utilidad', { exact: true })).toBeVisible();
  await expect(page.getByText(/Incluye \$200,000.00 de anticipos/)).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Materiales' })).toHaveAttribute('aria-valuetext', '53%');
  await expect(page.getByText('20.0%').filter({ visible: true })).toBeVisible();
  await expect(page.getByText('$106,250.00').filter({ visible: true })).toBeVisible();
  await expect(page.getByText('La utilidad no incluye cargas sociales')).toBeVisible();
  // Cost, profit and margin of the project without a budget.
  await expect(page.getByText('Sin presupuesto', { exact: true }).filter({ visible: true })).toHaveCount(3);
  await expect(page.getByRole('columnheader', { name: 'Contrato sin IVA' })).toHaveCount(1);
  expect(await legible(page)).toEqual([]);
  await page.getByLabel('Obra', { exact: true }).selectOption('Casa García');
  await expect.poll(() => asked.at(-1)).toEqual({ from: '2026-01-01', to: '2026-01-31', project_id: 'p1' });
  await page.getByRole('button', { name: 'Compartir PDF' }).filter({ visible: true }).click();
  await expect(page.getByRole('link', { name: 'Descargar' })).toBeVisible();
  expect(printed).toEqual([{ kind: 'flow', from: '2026-01-01', to: '2026-01-31', project_id: 'p1' }]);
});

test('a period without movements says it, and keeps the result of each project', async ({ page }) => {
  await open(page, '/reportes/flujo');
  await givesFocusBack(page, page.getByRole('button', { name: 'Elegir periodo' }));
  await page.getByRole('button', { name: 'Elegir periodo' }).click();
  await page.getByLabel('Mes anterior').check();
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.getByText('No hay movimientos en este periodo')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Casa García' }).filter({ visible: true })).toHaveAttribute('href', '/proyectos/p1');
});

test('who does not see costs has no reports', async ({ page }) => {
  await open(page, '/reportes/flujo', 'resident');
  await expect(page.getByText('$173,000.00')).toHaveCount(0);
});

test('the account of a client is prepared with a note, without costs', async ({ page }) => {
  const { printed } = await open(page, '/reportes/clientes');
  await expect(page.getByText('$25,000.00').filter({ visible: true })).toBeVisible();
  expect(await legible(page)).toEqual([]);
  await page.getByRole('button', { name: 'Enviar estado de cuenta de Familia García' }).click();
  await page.getByLabel('Nota (opcional)').fill('Gracias por su confianza');
  await page.getByRole('button', { name: 'Preparar PDF' }).click();
  await expect(page.getByRole('link', { name: 'Descargar' })).toBeVisible();
  expect(printed).toEqual([{ kind: 'client', client_id: 'c1', note: 'Gracias por su confianza' }]);
});

test('the report of a project leaves without amounts unless they are added', async ({ page }) => {
  const { printed } = await open(page, '/reportes/obra');
  await page.getByRole('button', { name: 'Compartir', exact: true }).click();
  await expect(page.getByText('Elige una obra.')).toBeVisible();
  await page.getByLabel('Obra', { exact: true }).selectOption('Casa García');
  await page.getByRole('button', { name: 'Descargar', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Descargar' })).toBeVisible();
  expect(printed).toEqual([{ kind: 'project', project_id: 'p1', note: '', with_collected: false, with_costs: false }]);
  await page.keyboard.press('Escape');
  await page.getByLabel('Incluir importes cobrados').check();
  await page.getByLabel('Incluir costos y utilidad').check();
  await expect(page.getByText('Solo para uso interno: no lo mandes al cliente.')).toBeVisible();
  expect(await legible(page)).toEqual([]);
  await page.getByRole('button', { name: 'Compartir', exact: true }).click();
  await expect.poll(() => printed.at(-1)).toMatchObject({ with_collected: true, with_costs: true });
});

test('a resident prepares the report of their project, and is not offered amounts', async ({ page }) => {
  await open(page, '/reportes/obra?obra=p1', 'resident');
  await expect(page.getByLabel('Obra', { exact: true })).toHaveValue('p1');
  await expect(page.getByLabel('Incluir costos y utilidad')).toHaveCount(0);
});

test('a phone previews the report of the chosen project as the client will get it', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'The preview is for phones.');
  await open(page, '/reportes/obra', 'admin');
  const preview = page.getByRole('region', { name: 'Vista previa del reporte' });
  await expect(preview).toHaveCount(0);
  await page.getByLabel('Obra', { exact: true }).selectOption('Casa García');
  await expect(preview.getByRole('heading', { name: 'Avance de Casa García' })).toBeVisible();
  await expect(preview.getByText('27 ene 2026')).toBeVisible();
  await expect(preview.getByRole('img', { name: 'Logo de la empresa' })).toBeVisible();
  await expect(preview.getByRole('img', { name: /Foto de avance/ })).toHaveCount(2);
  await expect(preview.getByRole('progressbar', { name: 'Ejecutado' })).toHaveAttribute('aria-valuetext', '38%');
  await expect(preview.getByRole('progressbar', { name: 'Cobrado' })).toHaveCount(0);
  await page.getByLabel('Incluir importes cobrados').check();
  await expect(preview.getByRole('progressbar', { name: 'Cobrado' })).toHaveAttribute('aria-valuetext', '50%');
  await page.getByLabel('Nota de avance (opcional)').fill('Avanza el armado de la losa.');
  await expect(preview.getByText('Avanza el armado de la losa.')).toBeVisible();
  expect(await legible(page)).toEqual([]);
});

for (const [name, status, shown] of [['with its progress', 200, '38%'], ['when its progress does not load', 500, 'No pudimos cargar el avance']] as const) test(`the preview ${name} fits a narrow phone with letters twice as large`, async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, '/reportes/obra');
  if (status === 500) await page.route('**/api/projects/p1/summary', (route) => route.fulfill({ status, json: {} }));
  await page.getByLabel('Obra', { exact: true }).selectOption('Casa García');
  await expect(page.getByText(shown)).toBeVisible();
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  expect(await page.evaluate(() => [...document.querySelectorAll('main *, main')].filter((item) => item.getBoundingClientRect().right > 321).length)).toBe(0);
});

test('the preview of a resident has no amounts collected', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'The preview is for phones.');
  await open(page, '/reportes/obra?obra=p1', 'resident');
  const preview = page.getByRole('region', { name: 'Vista previa del reporte' });
  await expect(preview.getByRole('img', { name: /Foto de avance/ })).toHaveCount(2);
  await expect(preview.getByRole('progressbar')).toHaveCount(0);
  await expect(page.getByText('Cobrado')).toHaveCount(0);
  await expect(page.getByLabel('Incluir importes cobrados')).toHaveCount(0);
});

test('each spending bar goes under its name and amount, at full width', async ({ page }) => {
  await open(page, '/reportes/flujo');
  const bar = page.getByRole('progressbar', { name: 'Materiales' });
  const row = page.locator('.cc-progress', { has: bar });
  const [wide, inner, text] = await Promise.all([row.boundingBox(), bar.boundingBox(), row.getByText('Materiales').boundingBox()]);
  expect(inner!.width).toBeGreaterThan(wide!.width - 2);
  expect(inner!.y).toBeGreaterThanOrEqual(text!.y + text!.height);
});

test('what was collected is a list with its total and the note about advances', async ({ page }) => {
  await open(page, '/reportes/flujo');
  const collected = page.getByRole('region', { name: 'Qué se cobró' });
  await expect(collected.getByRole('progressbar')).toHaveCount(0);
  await expect(collected.getByRole('term').filter({ hasText: 'Total' })).toBeVisible();
  await expect(collected.getByRole('definition').last()).toHaveText('$485,000.00');
  await expect(collected.getByText(/Incluye \$200,000.00 de anticipos/)).toBeVisible();
});

test('the results by project sit in one card with a single heading', async ({ page }) => {
  await open(page, '/reportes/flujo');
  await expect(page.locator('section.cc-card').filter({ has: page.getByRole('heading', { name: 'Resultado por obra' }) })).toHaveCount(1);
  const caption = await page.locator('caption', { hasText: 'Resultado por obra' }).boundingBox();
  expect(caption!.height).toBeLessThanOrEqual(1);
});

test('the index leads to the result of each project, with dark icons', async ({ page }) => {
  await open(page, '/reportes');
  await expect(page.locator('.cc-links .cc-list__icon.cc-tone--dark')).toHaveCount(4);
  await page.getByRole('link', { name: /Resultado por obra/ }).click();
  await expect(page).toHaveURL(/\/reportes\/flujo#results$/);
  await expect(page.getByRole('heading', { name: 'Resultado por obra' })).toBeInViewport();
});

test('the balances of the clients are rows on a phone and a table on a desktop', async ({ page, isMobile }) => {
  await open(page, '/reportes/clientes');
  await expect(page.getByRole('button', { name: 'Enviar estado de cuenta de Familia García' })).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(isMobile ? 0 : 1);
  await expect(page.getByText('ISR retenido')).toHaveCount(0);
  if (!isMobile) return void await expect(page.locator('.cc-card').getByRole('table')).toHaveCount(1);
  const row = page.getByRole('listitem').filter({ hasText: 'Familia García' });
  for (const text of ['Contratado $616,250.00', 'Cobrado $300,000.00', 'Por cobrar $25,000.00']) await expect(row).toContainText(text);
});

test('what a client withheld is beside what was collected', async ({ page, isMobile }) => {
  await open(page, '/reportes/clientes');
  await page.route('**/api/reports/clients', (route) => route.fulfill({ json: { data: [{ id: 'c1', name: 'Familia García', projects: 1, contract_cents: 11_600_00, collected_cents: 11_475_00, withheld_cents: 125_00, pending_cents: 0 }] } }));
  await page.reload();
  await expect(page.getByRole(isMobile ? 'listitem' : 'row').filter({ hasText: 'Familia García' })).toContainText(isMobile ? 'ISR retenido $125.00' : '$11,475.00$125.00$0.00');
});

test('the export of the balances says how many clients and what they owe', async ({ page }) => {
  await open(page, '/reportes/clientes');
  await exportSays(page, '1 cliente, $25,000.00 por cobrar.');
});

test('the export of the flow says its amount and how many projects it has', async ({ page }) => {
  await open(page, '/reportes/flujo');
  await expect(page.getByText('$173,000.00')).toBeVisible();
  await exportSays(page, 'Flujo de $173,000.00 y resultado de 2 obras.');
});
