import { expect, type Locator, type Page, test } from '@playwright/test';
import type * as Records from '@/lib/offline/records';
import type * as Store from '@/lib/offline/store';
import { legible as violations } from './legible';
import { loadOffline } from './offline';

declare const offline: typeof Records & typeof Store;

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

test('an Admin sees that the charge waits because its email did not leave, also without a signal and until its day', async ({ page, isMobile }) => {
  let answer: object | null = { ...home, postponed_charge: { day: '2026-01-29', total_cents: 139_084 } };
  await open(page, () => answer);
  const notice = page.getByText('No pudimos entregar el correo que avisa del cobro de tu plan, así que lo pospusimos. La nueva fecha es el 29 ene 2026: $1,390.84, IVA incluido.');
  await expect(notice).toBeVisible();
  await expect(page.getByRole('link', { name: 'Revisar mi correo' })).toHaveAttribute('href', '/ajustes/perfil');
  expect(await violations(page)).toEqual([]);
  if (isMobile) expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  answer = null;
  await page.reload();
  await expect(page.getByText(/^Estos datos son de/)).toBeVisible();
  await expect(notice).toBeVisible();
  expect(await violations(page)).toEqual([]);
  // What was kept is from before the charge.
  await page.clock.setFixedTime(new Date('2026-01-30T18:00:00Z'));
  await page.reload();
  await expect(page.getByText(/^Estos datos son de/)).toBeVisible();
  await expect(notice).toHaveCount(0);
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

const roberto = { user_id: ana, profile: { name: 'Roberto' }, organization: { id: one, name: 'Constructora López', role: 'admin', project_ids: [] as string[], limits: {} } };
const early = { ...home, money: { ...home.money, current: flow({ flow_cents: 999_000_00 }) } };
const now = { ...home, attention: { count: 1, items: [matter('budget', 'critical', { title: 'Muros', amount_cents: 77_00 })] } };
/** Writes down, before it is painted, that the early answer was drawn. */
const watch = (page: Page) => page.addInitScript(() => {
  new MutationObserver(() => { if (document.body?.innerText.includes('$999,000.00')) sessionStorage.setItem('seen', 'yes'); }).observe(document, { childList: true, subtree: true, characterData: true });
});
const wasDrawn = (page: Page) => page.evaluate(() => sessionStorage.getItem('seen') === 'yes');

/** Comes back to the start with `/api/me` on hold: what is asked ahead has $999,000.00, and what is asked after it is `later`. */
async function comeBack(page: Page, later: object) {
  await watch(page);
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [], next_cursor: null } }));
  // Without the first download, which erases what was kept and asks again.
  await page.route('**/api/sync/pull**', (route) => route.abort());
  await open(page, () => home);
  await expect(page.getByText('$173,000.00')).toBeVisible();
  let asked = 0;
  await page.route(/\/api\/dashboard/, (route) => { asked += 1; return route.fulfill({ json: asked === 1 ? early : later }); });
  let answer: (one: object) => void = () => {};
  const answered = new Promise<object>((resolve) => { answer = resolve; });
  await page.route('**/api/me', async (route) => route.fulfill(await answered));
  await page.reload();
  await expect.poll(() => asked).toBe(1);
  return { asked: () => asked, answer };
}

test('coming back asks for the start once, together with who enters, and each return asks again', async ({ page }) => {
  const { asked, answer } = await comeBack(page, now);
  expect(await wasDrawn(page)).toBe(false);
  answer({ json: roberto });
  await expect(page.getByText('$999,000.00')).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(asked()).toBe(1);
  await page.getByRole('link', { name: 'Finanzas', exact: true }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL('/finanzas');
  await page.getByRole('link', { name: 'Inicio', exact: true }).filter({ visible: true }).first().click();
  await expect(page.getByText('$77.00')).toBeVisible();
  expect(asked()).toBe(2);
});

for (const [why, answer] of Object.entries({ 'the session ended': { status: 401, json: {} }, 'the access ended': { status: 403, json: {} }, 'there is no company': { json: { ...roberto, organization: null } } })) {
  test(`what was asked ahead is never drawn when ${why}`, async ({ page }) => {
    (await comeBack(page, now)).answer(answer);
    await expect(page).toHaveURL(/\/(entrar|empresas)$/);
    expect(await wasDrawn(page)).toBe(false);
  });
}

const luis = '50000000-0000-4000-8000-000000000002';
const two = '60000000-0000-4000-8000-000000000002';
const resident = { ...roberto, organization: { ...roberto.organization, role: 'resident', project_ids: ['p1'] } };
const changes: Record<string, [me: object, later: object, before?: (page: Page) => Promise<unknown>]> = {
  'another person entered in another tab': [{ ...roberto, user_id: luis }, { ...now, user_id: luis }],
  'another tab changed the company': [{ ...roberto, organization: { ...roberto.organization, id: two } }, { ...now, organization_id: two }],
  'the role went down': [resident, { ...now, money: null }],
  'it is already old': [roberto, now, (page) => page.clock.setFixedTime(new Date('2026-01-28T18:00:11Z'))],
  'who enters was asked again': [roberto, now, (page) => page.evaluate(() => { window.dispatchEvent(new Event('online')); })],
};
for (const [why, [me, later, before]] of Object.entries(changes)) {
  test(`what was asked ahead is thrown away when ${why}`, async ({ page }) => {
    const { asked, answer } = await comeBack(page, later);
    await before?.(page);
    answer({ json: me });
    await expect(page.getByText('$77.00')).toBeVisible();
    expect(asked()).toBeGreaterThan(1);
    expect(await wasDrawn(page)).toBe(false);
  });
}

test('after a failure to say who enters, trying again asks for the start with what they may see now', async ({ page }) => {
  await watch(page);
  let [me, start]: object[] = [{ status: 500, json: {} }, early];
  await page.route('**/api/me', (route) => route.fulfill(me!));
  await page.route(/\/api\/dashboard/, (route) => route.fulfill({ json: start }));
  await page.goto('/inicio');
  await expect(page.getByText('No pudimos cargar tu cuenta.')).toBeVisible();
  [me, start] = [{ json: resident }, { ...now, money: null }];
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByText('$77.00')).toBeVisible();
  expect(await wasDrawn(page)).toBe(false);
});

test('signing out in another tab, or going back after it, draws nothing of who left', async ({ page, context }) => {
  const { answer } = await comeBack(page, now);
  const other = await context.newPage();
  await other.route('**/api/me', (route) => route.fulfill({ json: roberto }));
  await other.route('**/api/auth/sign-out', (route) => route.fulfill({ json: {} }));
  await other.goto('/inicio');
  await other.goto('/ajustes');
  await other.getByRole('button', { name: 'Cerrar sesión' }).filter({ visible: true }).first().click();
  await expect(other).toHaveURL('/entrar');
  answer({ status: 401, json: {} });
  await expect(page).toHaveURL('/entrar');
  expect(await wasDrawn(page)).toBe(false);
  await watch(other);
  await other.route('**/api/me', (route) => route.fulfill({ status: 401, json: {} }));
  let asked = 0;
  await other.route(/\/api\/dashboard/, (route) => { asked += 1; return route.fulfill({ json: early }); });
  await other.goBack();
  await expect(other).toHaveURL('/entrar');
  expect([asked, await wasDrawn(other)]).toEqual([0, false]);
});

test('an early answer from before a change of access is not kept for when there is no signal', async ({ page }) => {
  const { answer } = await comeBack(page, now);
  await loadOffline(page);
  await page.evaluate(async (account) => {
    const store = await offline.LocalStore.open(account);
    await offline.saveDownload(store, undefined, { changes: [], next_cursor: 'c1', has_more: false, project_ids: [], is_first: true });
    store.close();
  }, { userId: ana, organizationId: one });
  answer({ json: roberto });
  await expect(page.getByText('$999,000.00')).toBeVisible();
  await page.route(/\/api\/dashboard/, (route) => route.abort());
  await page.reload();
  await expect(page.getByText('No pudimos cargar tu resumen')).toBeVisible();
});

test('a start that never answers leaves its place to the saved one in 15 seconds', async ({ page }) => {
  await open(page, () => home);
  await expect(page.getByText('$173,000.00')).toBeVisible();
  await page.route(/\/api\/dashboard/, () => {});
  await page.reload();
  await expect(page.getByText(/^Estos datos son de/)).toBeVisible({ timeout: 18_000 });
});
