import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const id = '20000000-0000-4000-8000-000000000001';
const jose = { id, name: 'José Martínez', kind: 'site', category: 'Fierrero', daily_wage_cents: 400_00, work_hours: '8', lunch_hours: '1', pays_overtime: true, overtime_rate_cents: 50_00, phone: null, wage_includes_rest: false, trade: 'mason', status: 'active', terminated_on: null, version: 1, projects: [] };
const list = { data: [], next_cursor: null, counts: { active: 1, inactive: 0 }, categories: { site: ['Fierrero'], office: [] }, trades: ['mason'] };
const warnings = ['El sueldo es menor que el mínimo de su oficio: $401.60 por día.'];
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id: rule }) => rule);
const save = (page: Page, name: string) => page.getByRole('button', { name }).filter({ visible: true }).click();

/** Answers each change with the next one of `answers`. */
async function enter(page: Page, answers: { status: number; json: object }[], worker: object = jose) {
  const sent: Record<string, unknown>[] = [];
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'manager', project_ids: [], limits: {} } } }));
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [], next_cursor: null } }));
  await page.route('**/api/employees?*', (route) => route.fulfill({ json: list }));
  await page.route(/\/api\/employees(\/[^/?]+)?$/, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: worker });
    sent.push(route.request().postDataJSON());
    return route.fulfill(answers[sent.length - 1]!);
  });
  return sent;
}
const refused = (fields: object) => ({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos del trabajador.', fields } } });

test('a new wage asks from which day, and says why it was refused or what to review', async ({ page }) => {
  const minimum = 'El sueldo mínimo de tu zona es de $348.12 por día.';
  const sent = await enter(page, [refused({ daily_wage_cents: minimum }), { status: 200, json: { ...jose, warnings } }]);
  await page.goto(`/personal/${id}/editar`);
  await expect(page.getByLabel('¿El sueldo ya incluye el descanso?')).toHaveValue('no');
  await expect(page.getByLabel('Oficio para el sueldo mínimo')).toHaveValue('mason');
  await expect(page.getByLabel('Oficio para el sueldo mínimo').locator('option')).toHaveText(['Ninguno', 'Oficial de albañilería']);
  const day = page.getByLabel('Desde qué día');
  await expect(day).toHaveCount(0);
  await page.getByLabel('Pago por hora extra').fill('60');
  await expect(day).toBeVisible();
  await page.getByLabel('Pago por hora extra').fill('50');
  await expect(day).toHaveCount(0);
  await page.getByLabel('Sueldo por día').fill('300');
  await expect(day).toHaveValue(await day.getAttribute('max') ?? '');
  await expect(page.getByText('Cuenta en las listas de ese día en adelante')).toBeVisible();
  await day.fill('2026-01-12');
  await save(page, 'Guardar cambios');
  await expect(page.getByText(minimum)).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('Sueldo por día').fill('390');
  await page.getByLabel('¿El sueldo ya incluye el descanso?').selectOption('Como la empresa');
  await save(page, 'Guardar cambios');
  await expect(page.getByText(warnings[0]!)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guardar cambios' })).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  expect(sent[1]).toMatchObject({ daily_wage_cents: 390_00, wage_from: '2026-01-12', wage_includes_rest: null, trade: 'mason', version: 1 });
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.waitForURL(`**/personal/${id}`);
});

test('without a new wage no day is asked nor sent', async ({ page }) => {
  const sent = await enter(page, [{ status: 200, json: jose }]);
  await page.goto(`/personal/${id}/editar`);
  await page.getByLabel('Teléfono').fill('7715550121');
  await save(page, 'Guardar cambios');
  await page.waitForURL(`**/personal/${id}`);
  expect(sent).toHaveLength(1);
  expect(sent[0]).not.toHaveProperty('wage_from');
});

test('a new worker says the rest and the trade, and a warning waits to be read', async ({ page }) => {
  const sent = await enter(page, [{ status: 201, json: { ...jose, warnings } }]);
  await page.goto('/personal/nuevo');
  await page.getByLabel('Nombre completo').fill('Hugo Ramírez');
  await page.getByLabel('Puesto', { exact: true }).fill('Fierrero');
  await page.getByLabel('Sueldo por día').fill('390');
  await page.getByLabel('¿El sueldo ya incluye el descanso?').selectOption('Sí');
  await page.getByLabel('Oficio para el sueldo mínimo').selectOption('Oficial de albañilería');
  await expect(page.getByLabel('Desde qué día')).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  await save(page, 'Guardar trabajador');
  await expect(page.getByText(warnings[0]!)).toBeVisible();
  expect(sent[0]).toMatchObject({ wage_includes_rest: true, trade: 'mason', daily_wage_cents: 390_00 });
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.waitForURL('**/personal');
});

test('the day of the current wage is corrected, and what another day replaces is said', async ({ page }) => {
  const wages = [[null, 400_00, 50_00], ['2026-01-08', 430_00, 50_00], ['2026-01-12', 450_00, 50_00], ['2026-01-20', 450_00, 60_00]].map(([starts_on, daily_wage_cents, overtime_rate_cents]) => ({ starts_on, daily_wage_cents, overtime_rate_cents }));
  const worker = { ...jose, daily_wage_cents: 450_00, overtime_rate_cents: 60_00, wages };
  const sent = await enter(page, [refused({ wage_from: 'Elige el 5 ene 2026 o un día posterior: ese día se registró.' }), { status: 200, json: worker }], worker);
  await page.goto(`/personal/${id}/editar`);
  const [day, wage, rate, said] = [page.getByLabel('Desde qué día'), page.getByLabel('Sueldo por día'), page.getByLabel('Pago por hora extra'), page.getByText(/^Reemplaza /)];
  await expect(day).toHaveValue('2026-01-12');
  await expect(said).toHaveCount(0);
  // Another amount starts today, unless it says another day.
  await wage.fill('460');
  await expect(day).toHaveValue(await day.getAttribute('max') ?? '');
  await day.fill('2026-01-10');
  await expect(said).toHaveText(['Reemplaza el sueldo de $450.00 que empezó el 12 ene 2026.']);
  await day.fill('2026-01-12');
  await expect(said).toHaveCount(0);
  await wage.fill('450');
  await rate.fill('70');
  await expect(said).toHaveText(['Reemplaza el pago por hora extra de $60.00 que empezó el 20 ene 2026.']);
  await rate.fill('60');
  // Only another day for the same wage: it is not replaced, but the one before is.
  await day.fill('2026-01-04');
  await expect(said).toHaveText(['Reemplaza el sueldo de $430.00 que empezó el 8 ene 2026.']);
  expect(await violations(page)).toEqual([]);
  await save(page, 'Guardar cambios');
  await expect(page.getByText('ese día se registró')).toBeVisible();
  await day.fill('2026-01-07');
  await save(page, 'Guardar cambios');
  await page.waitForURL(`**/personal/${id}`);
  expect(sent.map((one) => [one.daily_wage_cents, one.wage_from])).toEqual([[450_00, '2026-01-04'], [450_00, '2026-01-07']]);
});
