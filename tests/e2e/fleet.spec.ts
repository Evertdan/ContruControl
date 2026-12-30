import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const digger = {
  id: 'q1', version: 1, archived_at: null, name: 'Retroexcavadora CAT 320', kind: 'machinery', ownership: 'owned', status: 'active', meter_unit: 'hours', meter_value: '2500', next_maintenance_meter: '3000', monthly_hours: '160', maintenance_interval: '500', fuel_liters_per_hour: '7',
  operator_employee_id: 'e1', operator: 'Luis Hernández', project_id: 'p1', project: 'Casa García', failures: [] as object[], monthly_cost_cents: 40_000_00, fuel_price_cents: 25_00, hourly_cost: { base_cents: 250_00, operator_cents: 62_50, fuel_cents: 175_00, total_cents: 487_50 } as object | undefined,
};
const truck = { ...digger, id: 'q2', name: 'Camioneta Ford F-150', kind: 'vehicle', status: 'failure', meter_unit: 'km', meter_value: '91000', next_maintenance_meter: '90000', monthly_hours: '0', operator: null, project: null, hourly_cost: { base_cents: null, operator_cents: 0, fuel_cents: 0, total_cents: null },
  failures: [{ id: 'f1', failure_type: 'mechanical', severity: 'critical', description: 'Fuga de agua', reported_at: '2026-01-26T23:20:00Z', reported_by: 'Luis Hernández', photos: [] }] };
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, path: string, role = 'manager') {
  const asked: string[] = [];
  const { hourly_cost: _, monthly_cost_cents: _cost, fuel_price_cents: _price, ...withoutCosts } = digger;
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route(/\/api\/equipment/, (route) => {
    const { pathname, search } = new URL(route.request().url());
    if (pathname.endsWith('/events')) return route.fulfill({ json: { data: [], next_cursor: null } });
    if (pathname !== '/api/equipment') return route.fulfill({ json: pathname.endsWith('q2') ? truck : role === 'resident' ? withoutCosts : digger });
    asked.push(search);
    return route.fulfill({ json: { data: role === 'resident' ? [withoutCosts] : [truck, digger], next_cursor: null, totals: { active: 1, failure: 1, maintenance: 0, inactive: 0, in_transit: 0 } } });
  });
  await page.goto(path);
  return asked;
}

test('the fleet says how many work, what each hour costs and what is wrong', async ({ page }) => {
  const asked = await open(page, '/equipos');
  await expect(page.getByText('1 operando · 1 con falla').filter({ visible: true })).toBeVisible();
  await expect(page.getByText(/\$487\.50/).filter({ visible: true })).toBeVisible();
  // The truck has no hours in a month: that is not a cost of zero.
  await expect(page.getByText('Sin datos', { exact: true }).filter({ visible: true })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Con falla' }).click();
  await expect.poll(() => asked.at(-1)).toBe('?status=failure');
  await page.getByLabel('Ver archivados').check();
  await expect.poll(() => asked.at(-1)).toBe('?status=failure&archived=true');
});

test('the cost of an hour adds its parts, and the next service says what is left', async ({ page }) => {
  await open(page, '/equipos/q1');
  const cost = page.getByRole('region', { name: 'Costo por hora' });
  for (const part of ['$250.00', '$62.50', '$175.00', '$487.50']) await expect(cost.getByText(part)).toBeVisible();
  await expect(page.getByText('A las 3,000 h. Faltan 500 h.')).toBeVisible();
  // 500 h between services and 500 h left: nothing is used yet.
  await expect(page.getByRole('progressbar', { name: 'Usado desde el último servicio' })).toHaveAttribute('value', '0');
  expect(await violations(page)).toEqual([]);
});

test('the cost of an hour is the figure of the machine, with its meter and what was spent on a desktop', async ({ page, isMobile }) => {
  await open(page, '/equipos/q1');
  await page.route(/\/api\/equipment\/q1\/events/, (route) => route.fulfill({ json: { data: [], next_cursor: null, spent_this_month_cents: 9_100_00 } }));
  await page.reload();
  if (isMobile) {
    await expect(page.getByRole('region', { name: 'Cuesta por hora' })).toContainText('$487.50');
    return;
  }
  const figures = page.getByRole('region', { name: 'Resumen' });
  for (const text of ['$487.50', 'Equipo, operador y diésel', '2,500 h', 'Faltan 500 h para servicio', '$9,100.00']) await expect(figures.getByText(text)).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('without hours there is no cost, which is not zero; a serious failure stops it', async ({ page }) => {
  await open(page, '/equipos/q2');
  await expect(page.getByText('Faltan las horas de trabajo al mes para calcularlo.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Costo por hora' }).getByText('Sin datos')).toHaveCount(2);
  await expect(page.getByText('No se puede usar.')).toBeVisible();
  await expect(page.getByText('A los 90,000 km. Se pasó por 1,000 km.')).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Usado desde el último servicio' })).toHaveAttribute('value', '500');
  await expect(page.getByText('Cuesta por hora')).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
});

test('a resident sees where it is and its meter, without costs', async ({ page }) => {
  await open(page, '/equipos/q1', 'resident');
  await expect(page.getByText('2,500 h', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Costo por hora' })).toHaveCount(0);
});

test('a desktop also says what was reported', async ({ page, isMobile }) => {
  await open(page, '/equipos');
  await expect(page.getByText(/^Camioneta Ford F-150: Fuga de agua\. Reportada .+ por Luis Hernández\.$/)).toBeVisible({ visible: !isMobile });
});

test('the shortcuts of a machine are above its history, and a failure is reported from below on a phone', async ({ page, isMobile }) => {
  await open(page, '/equipos/q1', 'admin');
  await expect(page.getByRole('link', { name: 'Diésel' })).toHaveAttribute('href', '/equipos/uso?equipo=q1&registro=combustible');
  await expect(page.getByRole('link', { name: 'Servicio', exact: true })).toHaveAttribute('href', '/equipos/q1/servicio');
  await expect(page.getByRole('button', { name: 'Asignar', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Uso', exact: true })).toHaveCount(isMobile ? 1 : 0);
  await expect(page.getByRole('link', { name: 'Reportar falla' })).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Acción principal' }).getByRole('link', { name: 'Reportar falla' })).toHaveCount(isMobile ? 1 : 0);
  expect(await violations(page)).toEqual([]);
});

test('a resident registers use and fuel, but does not service or assign', async ({ page }) => {
  await open(page, '/equipos/q1', 'resident');
  await expect(page.getByRole('link', { name: 'Diésel' })).toBeVisible();
  await open(page, '/equipos/q2', 'resident');
  await expect(page.getByRole('link', { name: 'Combustible' })).toBeVisible(); // a truck can use gasoline
  await expect(page.getByRole('link', { name: 'Servicio', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Asignar', exact: true })).toHaveCount(0);
});

test('one stopped machine is said in singular', async ({ page }) => {
  await open(page, '/equipos');
  await page.route(/\/api\/equipment(\?|$)/, (route) => route.fulfill({ json: { data: [], next_cursor: null, totals: { active: 0, failure: 0, maintenance: 0, inactive: 1, in_transit: 0 } } }));
  await page.reload();
  await expect(page.getByText('1 inactivo', { exact: true }).filter({ visible: true })).toBeVisible();
});

test('each row of a phone ends in a chevron, with its cost on one line and a picture of what it is', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'The rows are only of a phone');
  await open(page, '/equipos');
  const rows = page.getByRole('list', { name: 'Equipos' }).getByRole('link');
  expect((await page.getByText('$487.50/h').filter({ visible: true }).boundingBox())!.height).toBeLessThan(30);
  for (const row of [rows.nth(0), rows.nth(1)]) {
    const [whole, chevron] = [(await row.boundingBox())!, (await row.locator(':scope > svg').boundingBox())!];
    expect(whole.x + whole.width - (chevron.x + chevron.width)).toBeLessThan(24);
  }
  // A truck and a digger are told apart by their picture.
  await expect(rows.nth(0).locator('.cc-thumb path')).toHaveAttribute('d', /^M2 5h12/);
  await expect(rows.nth(1).locator('.cc-thumb path')).toHaveAttribute('d', /^M4 14h8/);
});

test('the states of a phone are in one row, and the archived ones are asked for after the list', async ({ page, isMobile }) => {
  await open(page, '/equipos');
  const list = isMobile ? page.getByRole('list', { name: 'Equipos' }) : page.getByRole('table');
  // What arrives moves the page: it is measured once it is there.
  await expect(list).toBeVisible();
  const top = async (name: string) => (await page.getByRole('button', { name }).boundingBox())!.y;
  await expect(async () => expect(await top('En tránsito')).toBe(await top('Todos'))).toPass({ timeout: 20_000 });
  const box = (await list.boundingBox())!;
  expect((await page.getByLabel('Ver archivados').boundingBox())!.y).toBeGreaterThan(box.y + box.height);
  if (!isMobile) await expect(page.getByRole('columnheader', { name: 'Costo/h' })).toBeVisible();
});

test('a phone reads cost, service, buttons and history; a desktop has the history beside the cost', async ({ page, isMobile }) => {
  await open(page, '/equipos/q1', 'admin');
  const at = async (name: string) => (await page.getByRole('region', { name, exact: true }).boundingBox())!;
  const [cost, history] = [await at('Costo por hora'), await at('Historial')];
  const fuel = (await page.getByRole('link', { name: 'Diésel' }).boundingBox())!;
  if (isMobile) {
    await expect(page.getByText('Por hora', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Costo por hora' })).toBeHidden();
    expect(fuel.y).toBeGreaterThan(cost.y);
    expect(history.y).toBeGreaterThan(fuel.y);
    expect((await at('Datos')).y).toBeGreaterThan(history.y);
    return;
  }
  await expect(page.getByText('Total', { exact: true })).toBeVisible();
  expect(Math.abs(cost.y - history.y)).toBeLessThan(2);
  expect(cost.x).toBeGreaterThan(history.x + history.width);
  expect(fuel.x).toBeGreaterThan(history.x + history.width);
});

test('what is left for the next service is said under its own title', async ({ page }) => {
  await open(page, '/equipos/q1', 'admin');
  const service = page.getByRole('region', { name: /^Próximo (mantenimiento|servicio)/ });
  const [title, left] = [service.getByRole('heading'), service.getByText('Faltan 500 h.')];
  expect((await left.boundingBox())!.y).toBeGreaterThan((await title.boundingBox())!.y);
  await expect(page.getByRole('region', { name: 'Datos' })).not.toContainText('Faltan');
  await expect(page.getByRole('region', { name: 'Costo por hora' })).not.toContainText('Faltan');
  // Nothing comes between what an hour costs and the next service, where «Operador» is its last name.
  const cost = (await page.getByRole('region', { name: 'Costo por hora' }).boundingBox())!;
  const box = (await service.boundingBox())!;
  expect(box.y - (cost.y + cost.height)).toBeLessThan(24);
});
