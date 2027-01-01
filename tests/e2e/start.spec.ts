import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';

const [ana, one] = ['50000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000001'];
const matter = (kind: string, severity: string, more = {}) => ({ kind, severity, id: `m-${kind}`, project_id: 'p1', project_name: 'Casa García', title: 'EST-2026-003', amount_cents: null, date: null, ...more });
const flow = (more = {}) => ({ from: '2026-01-01', to: '2026-01-31', cash_in_cents: 485_000_00, cash_in_count: 4, cash_out_cents: 312_000_00, cash_out_count: 38, flow_cents: 173_000_00, ...more });
const home = {
  user_id: ana, organization_id: one, generated_at: '2026-01-28T17:32:00Z', today: '2026-01-28',
  money: { current: flow(), previous: flow({ flow_cents: 200_000_00 }), receivable: { total_cents: 175_044_00, overdue_cents: 0, next_due_date: '2026-01-30' }, payable: { total_cents: 0, overdue_cents: 0, next_due_date: null } },
  projects: { count: 5, latest: [{ id: 'p1', name: 'Casa García', client_name: 'Familia García', money: { estimated_profit_cents: 106_250_00, physical_progress: '0.38', financial_progress: '0.5', is_out_of_step: true } }, { id: 'p2', name: 'Nave Sur', client_name: 'Logística del Norte', money: { estimated_profit_cents: null, physical_progress: null, financial_progress: '0.2', is_out_of_step: false } }] },
  people: { site: 23, office: 4, payroll_to_pay_cents: 12_500_00 }, equipment: { available: 3, in_use: 8, in_transit: 0, rented: 0, in_repair: 1 },
  attention: { count: 12, items: [matter('receivable', 'critical', { amount_cents: 30_044_00, date: '2026-01-30' }), matter('budget', 'critical', { title: 'Cimentación', amount_cents: 3_500_00 }), matter('approval', 'warning', { title: 'Renta de retroexcavadora', amount_cents: 24_350_00 })] },
};
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, answer: () => object | null, role = 'admin', project_ids: string[] = []) {
  const asked: string[] = [];
  await page.clock.setFixedTime(new Date('2026-01-28T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: ana, profile: { name: 'Roberto' }, organization: { id: one, name: 'Constructora López', role, project_ids, limits: {} } } }));
  await page.route(/\/api\/dashboard/, (route) => {
    asked.push(new URL(route.request().url()).search);
    const json = answer();
    return json ? route.fulfill({ json }) : route.abort();
  });
  await page.goto('/inicio');
  return asked;
}

test('the start says how the money goes, what cannot wait and how the projects are', async ({ page, isMobile }) => {
  const asked = await open(page, () => home);
  await expect(page.getByRole('heading', { name: isMobile ? 'Hola, Roberto' : 'Resumen de enero' })).toBeVisible();
  const amounts = page.getByRole('region', { name: isMobile ? 'Flujo de enero 2026' : 'Flujo del mes' });
  for (const text of ['$173,000.00', '$27,000.00 menos que el periodo anterior', '$485,000.00', '$312,000.00', '$175,044.00', 'Lo próximo vence el 30 ene 2026']) await expect(amounts.getByText(text)).toBeVisible();
  const attention = page.getByRole('region', { name: 'Requiere tu atención' });
  await expect(attention.getByRole('link', { name: /Cobro vence en 2 días/ })).toHaveAttribute('href', '/finanzas/cobro/m-receivable');
  await expect(attention.getByRole('link', { name: /Cimentación excede su presupuesto/ })).toHaveAttribute('href', '/proyectos/p1/presupuesto/m-budget');
  await expect(attention.getByRole('link', { name: /Gasto por autorizar.*\$24,350\.00/ })).toHaveAttribute('href', '/finanzas/m-approval');
  await expect(attention.getByText('Y 9 más.')).toBeVisible();
  const projects = page.getByRole('region', { name: 'Obras activas' });
  await expect(projects.getByText('Desfasada')).toBeVisible();
  await expect(projects.getByText('La utilidad no incluye cargas sociales')).toBeVisible();
  if (isMobile) {
    await expect(projects.getByText('Utilidad estimada: $106,250.00')).toBeVisible();
    await expect(projects.getByText('Utilidad estimada: Sin presupuesto')).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
  }
  await expect(projects.getByRole('link', { name: 'Ver las 5' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Personal' }).getByText('$12,500.00')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Año' }).click();
  await expect.poll(() => asked.at(-1)).toBe('?period=year');
});

/** Where something is painted, to compare positions. */
const box = async (one: Locator) => (await one.boundingBox())!;

test('the desktop start follows its mockup, and nothing spills at 1280', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Only a desktop is laid out this way');
  await page.setViewportSize({ width: 1280, height: 900 });
  const long = 'Remodelación integral de la casa habitación de la familia García Hernández';
  const order = matter('order', 'warning', { id: 'o1', title: 'PED-2026-0047 · Concretos y materiales del Norte', amount_cents: 44_080_00 });
  await page.route('**/api/purchase-orders/o1', (route) => route.fulfill({ json: { id: 'o1', author: 'María Pérez' } }));
  const [first, second] = home.projects.latest;
  await open(page, () => ({ ...home, projects: { count: 2, latest: [{ ...first!, name: long }, second!] }, attention: { count: 2, items: [...home.attention.items.slice(0, 1), order] } }));
  await expect(page.getByRole('heading', { name: 'Resumen de enero' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Hola, Roberto' })).toHaveCount(0);

  // A white card with four figures side by side.
  const summary = page.getByRole('region', { name: 'Flujo del mes' });
  await expect(summary).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(summary.getByText('Cobrado menos gastado')).toBeVisible();
  const columns = [await box(summary.getByRole('heading', { name: 'Flujo del mes' }))];
  for (const name of ['Cobrado', 'Gastado', 'Por cobrar']) columns.push(await box(summary.getByRole('term').filter({ hasText: new RegExp(`^${name}$`) })));
  for (const [index, one] of columns.slice(1).entries()) {
    expect(Math.abs(one.y - columns[0]!.y)).toBeLessThan(8);
    expect(one.x).toBeGreaterThan(columns[index]!.x + 100);
  }

  const projects = page.getByRole('region', { name: 'Obras activas' });
  await expect(projects.getByRole('columnheader')).toHaveText(['Obra', 'Ejecutado', 'Cobrado', 'Utilidad est.', 'Estado']);
  const row = projects.getByRole('row', { name: new RegExp(long) });
  for (const text of ['38%', '50%', '$106,250.00', 'Desfasada']) await expect(row.getByText(text)).toBeVisible();
  await expect(row.getByRole('link', { name: long })).toHaveAttribute('href', '/proyectos/p1');
  await expect(projects.getByRole('row', { name: /Nave Sur/ }).getByText('Sin presupuesto')).toHaveCount(2);

  // What needs attention goes beside the projects, narrower, with the badge over the title.
  const attention = page.getByRole('region', { name: 'Requiere tu atención' });
  const [left, right] = [await box(projects), await box(attention)];
  expect(right.x).toBeGreaterThan(left.x + left.width);
  expect(left.width).toBeGreaterThan(right.width * 1.5);
  const item = attention.getByRole('link', { name: /Cobro vence en 2 días/ });
  expect((await box(item.getByText('Crítico'))).y).toBeLessThan((await box(item.getByText('Cobro vence en 2 días'))).y);

  const approve = page.getByRole('region', { name: 'Por autorizar' });
  await expect(approve.getByRole('columnheader')).toHaveText(['Concepto', 'Solicita', 'Obra', 'Importe con IVA', 'Acción']);
  await expect(approve.getByRole('link', { name: 'Revisar' })).toHaveAttribute('href', '/pedidos/o1');

  // The order of the mockup, and what it does not have goes after.
  const tops = [];
  for (const one of [summary, projects, approve, page.getByRole('region', { name: 'Personal' })]) tops.push((await box(one)).y);
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  const filters = await box(page.getByRole('group', { name: 'Periodo' }));
  expect(filters.y).toBeGreaterThan(tops[0]!);

  for (const region of [projects, approve]) expect(await region.evaluate((one) => one.scrollWidth - one.clientWidth)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280);
  expect(await violations(page)).toEqual([]);

  await page.getByRole('button', { name: 'Trimestre' }).click();
  await expect(page.getByRole('heading', { name: 'Resumen de enero a marzo' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Flujo del trimestre' })).toBeVisible();
  await page.getByRole('button', { name: 'Año' }).click();
  await expect(page.getByRole('heading', { name: 'Resumen de 2026' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Flujo del año' })).toBeVisible();
});

test('without a signal it shows the last data and says of when it is', async ({ page }) => {
  let answer: object | null = home;
  await open(page, () => answer);
  await expect(page.getByText('$173,000.00')).toBeVisible();
  answer = null;
  await page.reload();
  await expect(page.getByText(/^Estos datos son de hoy \d\d:32\. Pueden haber cambiado\.$/)).toBeVisible();
  await expect(page.getByText('$173,000.00')).toBeVisible();
  // Another period was never kept.
  await page.getByRole('button', { name: 'Trimestre' }).click();
  await expect(page.getByText('No pudimos cargar tu resumen')).toBeVisible();
  answer = home;
  await page.getByRole('button', { name: 'Mes', exact: true }).click();
  await expect(page.getByText(/^Estos datos son de/)).toHaveCount(0);
});

test('the first time on a phone, the download does not leave it without the last data', async ({ page }) => {
  // The first download erases what was kept before, and here it arrives after the start.
  let arrive = () => {};
  const shown = new Promise<void>((resolve) => { arrive = resolve; });
  await page.route('**/api/sync/pull**', async (route) => {
    await shown;
    await route.fulfill({ json: { changes: [], next_cursor: 'c1', has_more: false, project_ids: [], is_first: true } });
  });
  let answer: object | null = home;
  const asked = await open(page, () => answer);
  await expect(page.getByText('$173,000.00')).toBeVisible();
  const before = asked.length;
  arrive();
  await expect.poll(() => asked.length).toBeGreaterThan(before);
  await page.waitForLoadState('networkidle');
  answer = null;
  await page.reload();
  await expect(page.getByText(/^Estos datos son de/)).toBeVisible();
  await expect(page.getByText('$173,000.00')).toBeVisible();
});

test('who does not see amounts gets none, not a zero', async ({ page, isMobile }) => {
  await open(page, () => ({ ...home, money: null, people: { ...home.people, payroll_to_pay_cents: null }, projects: { count: 1, latest: [{ ...home.projects.latest[0], money: null }] }, attention: { count: 0, items: [] } }), 'manager');
  await expect(page.getByText('Todo está al día.')).toBeVisible();
  await expect(page.getByText('Casa García')).toBeVisible();
  await expect(page.getByText(/\$\d/)).toHaveCount(0);
  if (isMobile) return;
  await expect(page.getByRole('region', { name: 'Obras activas' }).getByRole('columnheader')).toHaveText(['Obra']);
  await expect(page.getByRole('region', { name: /^Flujo/ })).toHaveCount(0);
});

test('one project alone, its latest activity, and an expense decided from the desktop', async ({ page }, { project }) => {
  let answer: object = home;
  const decided: object[] = [];
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [{ id: 'p1', name: 'Casa García' }, { id: 'p2', name: 'Bodega Norte' }], next_cursor: null } }));
  await page.route('**/api/audit?*', (route) => route.fulfill({ json: { data: [{ id: 'e1', at: '2026-01-28T17:00:00Z', author: 'Ana Ruiz', summary: 'Registró un cobro' }], next_cursor: null } }));
  await page.route('**/api/transactions/m-approval', (route) => route.fulfill({ json: { id: 'm-approval', version: 3, type: 'expense', status: 'pending', created_by: 'luis', required_approver: 'admin', project_id: 'p1', description: 'Renta de retroexcavadora', total_cents: 24_350_00, names: { author: 'Luis Hernández', project: 'Casa García' } } }));
  await page.route('**/api/transactions/m-approval/decide', (route) => {
    decided.push(route.request().postDataJSON());
    answer = { ...home, attention: { count: 0, items: [] } };
    return route.fulfill({ json: {} });
  });
  const asked = await open(page, () => answer);
  await expect(page.getByRole('region', { name: 'Actividad reciente' }).getByText(/^Ana Ruiz · hoy/)).toBeVisible();
  await page.getByLabel('Obra', { exact: true }).selectOption('Casa García');
  await expect.poll(() => asked.at(-1)).toBe('?project_id=p1');
  const row = page.getByRole('row', { name: 'Renta de retroexcavadora' });
  if (project.name !== 'desktop') return expect(row).toBeHidden();
  await expect(row.getByRole('cell')).toContainText(['Renta de retroexcavadora', 'Luis Hernández', 'Casa García', '$24,350.00']);
  await expect(row.getByRole('button')).toHaveText(['Rechazar', 'Autorizar']);
  expect(await violations(page)).toEqual([]);
  await row.getByRole('button', { name: 'Autorizar' }).click();
  await expect(page.getByText('Gasto autorizado. Se cargó a Casa García.')).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(decided).toEqual([{ version: 3, decision: 'approved' }]);
});

test('the orders that this person may authorize join the expenses, and each one opens', async ({ page, isMobile }) => {
  const order = (id: string) => ({ kind: 'order', severity: 'warning', id, project_id: 'p1', project_name: 'Casa García', title: `PED-${id} · Ferretería`, amount_cents: 44_080_00, date: null });
  await page.route('**/api/purchase-orders/o1', (route) => route.fulfill({ json: { id: 'o1', author: 'María Pérez' } }));
  await page.route('**/api/purchase-orders/o2', (route) => route.fulfill({ status: 500, json: {} }));
  await open(page, () => ({ ...home, attention: { count: 2, items: [order('o1'), order('o2')] } }), 'manager', ['p1']);
  const region = page.getByRole('region', { name: 'Por autorizar' });
  if (isMobile) return expect(region).toBeHidden();
  await expect(region.getByRole('link', { name: 'PED-o1 · Ferretería' })).toHaveAttribute('href', '/pedidos/o1');
  await expect(region.getByRole('row', { name: 'PED-o1 · Ferretería' }).getByRole('cell')).toContainText(['PED-o1 · Ferretería', 'María Pérez', 'Casa García', '$44,080.00', 'Revisar']);
  // One that does not load its author does not hide, nor hides the others.
  await expect(region.getByRole('row', { name: 'PED-o2 · Ferretería' }).getByText('$44,080.00')).toBeVisible();
  await expect(region.getByRole('row')).toHaveCount(3); // with the headers
  expect(await violations(page)).toEqual([]);
});

test('the desktop quotes and takes the report from beside the title, only who can', async ({ page, isMobile }) => {
  await open(page, () => home);
  await expect(page.getByRole('link', { name: 'Nueva cotización' })).toHaveAttribute('href', '/cotizaciones/nueva');
  await expect(page.getByRole('link', { name: 'Descargar reporte' })).toHaveCount(isMobile ? 0 : 1);
  if (!isMobile) await expect(page.getByRole('link', { name: 'Descargar reporte' })).toHaveAttribute('href', '/reportes');
});

/** A finger that goes down the screen, as a touch screen says it. */
const pull = (page: Page, down: number, aside = 0) => page.evaluate(([x, y]) => {
  const target = document.querySelector('h1')!;
  const at = (clientX: number, clientY: number) => [new Touch({ identifier: 1, target, clientX, clientY })];
  const say = (type: string, touches: Touch[]) => target.dispatchEvent(new TouchEvent(type, { bubbles: true, touches }));
  say('touchstart', at(100, 100));
  say('touchmove', at(100 + x!, 100 + y!));
  say('touchend', []);
}, [aside, down]);

test('pulling down from the top updates the start once, and says it while it does', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Only a touch screen is pulled');
  const asked = await open(page, () => home);
  await expect(page.getByText('$173,000.00')).toBeVisible();
  const before = asked.length;
  // Neither a short pull, one to the side, nor one with the page scrolled.
  await pull(page, 40);
  await pull(page, 120, 90);
  await page.evaluate(() => window.scrollTo(0, 300));
  await pull(page, 200);
  await page.evaluate(() => window.scrollTo(0, 0));
  let arrive = () => {};
  const held = new Promise<void>((resolve) => { arrive = resolve; });
  await page.route(/\/api\/dashboard/, async (route) => { await held; await route.fallback(); });
  await pull(page, 200);
  await expect(page.getByRole('status').filter({ hasText: 'Actualizando…' })).toBeVisible();
  // The browser of Android would reload the whole page with the same gesture.
  await expect(page.locator('html')).toHaveCSS('overscroll-behavior-y', 'contain');
  expect(await violations(page)).toEqual([]);
  arrive();
  await expect(page.getByText('Actualizando…')).toHaveCount(0);
  expect(asked).toHaveLength(before + 1);
});
