import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const garcia = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García' };
const jose = { id: '20000000-0000-4000-8000-000000000001', name: 'José Martínez', kind: 'site', category: 'Oficial albañil', daily_wage_cents: 400_00, work_hours: '8', lunch_hours: '1', pays_overtime: true, overtime_rate_cents: 50_00, phone: '7715550121', status: 'active', terminated_on: null, version: 1, projects: [garcia] };
const laura = { ...jose, id: '20000000-0000-4000-8000-000000000002', name: 'Laura Vega', kind: 'office', category: 'Contadora', status: 'sick', projects: [] };
const list = { next_cursor: null, counts: { active: 2, inactive: 1 }, categories: { site: ['Ayudante', 'Yesero'], office: ['Contadora'] } };

async function enter(page: Page, role = 'manager') {
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [garcia], next_cursor: null } }));
}
const seen = (page: Page, text: string) => page.getByText(text).filter({ visible: true });
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

test('the list shows who works here, by state and kind, and finds one', async ({ page, isMobile }) => {
  await enter(page);
  const asked: string[] = [];
  await page.route('**/api/employees?*', (route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(query.toString());
    return route.fulfill({ json: { ...list, data: query.get('q') || query.get('state') === 'inactive' ? [] : query.get('kind') === 'office' ? [laura] : [jose, laura] } });
  });
  await page.goto('/personal');
  await expect(seen(page, 'José Martínez')).toBeVisible();
  await expect(seen(page, '2 personas activas')).toBeVisible();
  await expect(seen(page, 'Enfermo')).toBeVisible();
  if (!isMobile) await expect(seen(page, '$400.00').first()).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'De oficina' }).click();
  await expect(seen(page, 'José Martínez')).toHaveCount(0);
  await expect(seen(page, 'Laura Vega')).toBeVisible();
  await page.getByRole('button', { name: 'Todos' }).click();
  await page.getByRole('button', { name: 'Inactivos' }).click();
  await expect(page.getByText('No hay bajas')).toBeVisible();
  await page.getByRole('searchbox').fill('nadie');
  await expect(page.getByText('Nadie coincide')).toBeVisible();
  expect(asked.at(-1)).toBe('q=nadie&state=inactive');
});

test('a resident sees who works in their projects without what they earn', async ({ page }) => {
  await enter(page, 'resident');
  const { daily_wage_cents: _, overtime_rate_cents: __, ...shown } = jose;
  await page.route('**/api/employees?*', (route) => route.fulfill({ json: { ...list, counts: { active: 1, inactive: 0 }, data: [shown] } }));
  await page.goto('/personal');
  await expect(seen(page, '1 persona activa')).toBeVisible();
  await expect(seen(page, 'José Martínez')).toBeVisible();
  await expect(page.getByText('Sueldo por día')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Agregar trabajador' })).toHaveCount(0);
  await page.goto('/personal/nuevo');
  await expect(page.getByLabel('Nombre completo')).toHaveCount(0);
});

test('a new worker keeps their category, wage and overtime, and an error says which field', async ({ page }) => {
  await enter(page);
  await page.route('**/api/employees?*', (route) => route.fulfill({ json: { ...list, data: [jose] } }));
  const sent: Record<string, unknown>[] = [];
  await page.route('**/api/employees', (route) => {
    sent.push(route.request().postDataJSON());
    if (sent.length === 1) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos del trabajador.', fields: { daily_wage_cents: 'Escribe el sueldo por día.' } } } });
    return route.fulfill({ status: 201, json: jose });
  });
  await page.goto('/personal/nuevo');
  const save = () => page.getByRole('button', { name: 'Guardar trabajador' }).filter({ visible: true }).click();
  await page.getByLabel('Nombre completo').fill('Hugo Ramírez');
  await page.getByLabel('Puesto', { exact: true }).fill('Yesero');
  await expect(page.locator('datalist option[value="Yesero"]')).toHaveCount(1);
  await expect(page.getByLabel('Pago por hora extra')).toHaveCount(0);
  await save();
  await expect(page.getByText('Escribe el sueldo por día.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('Sueldo por día').fill('350.50');
  await page.getByLabel('Paga horas extra').check();
  await page.getByLabel('Pago por hora extra').fill('45');
  await page.getByLabel('Obra', { exact: true }).selectOption('Casa García');
  await save();
  await page.waitForURL('**/personal');
  expect(sent[0]).toMatchObject({ daily_wage_cents: null, pays_overtime: false, project_ids: [] });
  expect(sent[1]).toEqual({ id: sent[0]!.id, name: 'Hugo Ramírez', kind: 'site', category: 'Yesero', work_hours: '8', lunch_hours: '1', phone: '', daily_wage_cents: 350_50, pays_overtime: true, overtime_rate_cents: 45_00, project_ids: [garcia.id] });
});
