import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const garcia = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García' };
const jose = { employee_id: '20000000-0000-4000-8000-000000000001', name: 'José Martínez', category: 'Oficial albañil' };
const raul = { employee_id: '20000000-0000-4000-8000-000000000002', name: 'Raúl Gómez', category: 'Ayudante' };
const week = ['2026-01-19', '2026-01-20', '2026-01-21', '2026-01-22', '2026-01-23', '2026-01-24', '2026-01-25'];
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function enter(page: Page, role = 'manager', now = '2026-01-27T18:00:00Z') {
  await page.clock.setFixedTime(new Date(now));
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [garcia.id], limits: {} } } }));
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [garcia], next_cursor: null } }));
}

/** The week of the 19th: José was paid on Monday, and Raúl has no list on Saturday. */
async function openWeek(page: Page, role?: string) {
  await enter(page, role);
  const server = { sent: [] as Record<string, unknown>[], saturday: undefined as string | undefined };
  const day = (date: string, day_fraction: string, more = {}) => ({ date, id: date, version: 2, day_fraction, overtime_hours: '0', is_paid: false, ...more });
  await page.route('**/api/attendance**', (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (route.request().method() === 'PUT') {
      const change = route.request().postDataJSON();
      server.sent.push(change);
      if (change.date === '2026-01-21' && !change.reason) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa el pase de lista.', fields: { reason: 'Escribe por qué corriges ese día.' } } } });
      if (change.date === '2026-01-24') server.saturday = change.entries[0].day_fraction;
      return route.fulfill({ json: { employees: [] } });
    }
    if (query.get('date')) return route.fulfill({ json: { employees: [{ ...raul, pays_overtime: true, saved: query.get('date') === '2026-01-24' ? null : { version: 2, day_fraction: '0', overtime_hours: '0', entry_time: '07:00', exit_time: null, budget_category_id: null, is_paid: false } }] } });
    if (query.get('from') !== '2026-01-19') return route.fulfill({ json: { days: week, employees: [] } });
    return route.fulfill({ json: { days: week, employees: [
      { ...jose, days: [day('2026-01-19', '1', { is_paid: true }), day('2026-01-20', '1', { overtime_hours: '2' })], missing: [] },
      { ...raul, days: [day('2026-01-21', '0'), ...(server.saturday ? [day('2026-01-24', server.saturday)] : [])], missing: server.saturday ? [] : ['2026-01-24'] },
    ] } });
  });
  await page.goto('/personal/asistencia');
  await expect(page.getByText('Nadie trabajó aquí esa semana')).toBeVisible();
  await page.getByRole('button', { name: 'Semana anterior' }).click();
  await expect(page.getByRole('link', { name: 'José Martínez' })).toBeVisible();
  return server;
}

test('the week shows who has no list, and a day is corrected with its reason', async ({ page }) => {
  const server = await openWeek(page);
  await expect(page.getByText('A 1 persona le falta la lista de Sáb 24. Sin ella no se cierra la prenómina.')).toBeVisible();
  await expect(page.getByText('Dom 25')).toHaveCount(0);
  await expect(page.getByText('Casa García · 19 ene 2026 al 24 ene 2026').filter({ visible: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /José Martínez, Lun 19/ })).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Raúl Gómez, Sáb 24: Sin lista. Corregir' }).click();
  const dialog = page.getByRole('dialog', { name: 'Corregir asistencia' });
  await expect(dialog.getByText('Sáb 24 · sin lista')).toBeVisible();
  await expect(dialog.getByLabel('Motivo')).toHaveCount(0);
  await dialog.getByLabel('Horas extra').fill('1,5');
  expect(await violations(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('le falta la lista')).toHaveCount(0);
  await page.getByRole('button', { name: 'Raúl Gómez, Mié 21: Falta. Corregir' }).click();
  await dialog.getByLabel('Medio').check();
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog.getByText('Escribe por qué corriges ese día.')).toBeVisible();
  await dialog.getByLabel('Motivo').fill('Llegó a mediodía');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog).toHaveCount(0);
  expect(server.sent[0]).toEqual({ project_id: garcia.id, date: '2026-01-24', reason: '', entries: [{ employee_id: raul.employee_id, version: null, day_fraction: '1', overtime_hours: '1.5', entry_time: null, exit_time: null, budget_category_id: null }] });
  expect(server.sent[2]).toMatchObject({ reason: 'Llegó a mediodía', entries: [{ version: 2, day_fraction: '0.5', entry_time: '07:00' }] });
});

test('the accountant reads the week and changes nothing', async ({ page }) => {
  await openWeek(page, 'accountant');
  await expect(page.getByText('Sin lista', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Corregir/ })).toHaveCount(0);
});

test('a worker has their days with the totals', async ({ page }) => {
  await enter(page);
  const asked: string[] = [];
  await page.route('**/api/attendance?*', (route) => {
    asked.push(new URL(route.request().url()).search);
    return route.fulfill({ json: { name: jose.name, work_hours: '8', totals: { full_days: 1, half_days: 1, absences: 0, overtime_hours: '2' }, days: [{ date: '2026-01-19', project_id: garcia.id, project_name: garcia.name, day_fraction: '0.5', overtime_hours: '0' }, { date: '2026-01-20', project_id: garcia.id, project_name: garcia.name, day_fraction: '1', overtime_hours: '2' }] } });
  });
  await page.goto(`/personal/${jose.employee_id}/asistencia`);
  await expect(page.getByRole('heading', { name: 'Del 19 ene al 1 feb' })).toBeVisible();
  const [full, half] = [page.getByRole('listitem').first(), page.getByRole('listitem').nth(1)];
  await expect(full).toContainText('Mar 20 ene');
  await expect(full).toContainText('8 horas · 2 extra');
  await expect(full.getByRole('img', { name: 'Completo' })).toBeVisible();
  await expect(half).toContainText('Medio día');
  await expect(half.getByRole('img', { name: 'Medio' })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Anteriores' }).click();
  await expect.poll(() => asked.at(-1)).toContain('from=2026-01-05&to=2026-01-18');
});

test('a week with work on Sunday ends on that Sunday', async ({ page }) => {
  await enter(page);
  const sunday = { date: '2026-01-25', id: 's', version: 1, day_fraction: '1', overtime_hours: '0', is_paid: false };
  await page.route('**/api/attendance**', (route) => route.fulfill({ json: { days: week, employees: [{ ...jose, days: [sunday], missing: [] }] } }));
  await page.goto('/personal/asistencia');
  await expect(page.getByRole('link', { name: 'José Martínez' })).toBeVisible();
  await expect(page.getByText('Casa García · 26 ene 2026 al 31 ene 2026').filter({ visible: true })).toHaveCount(0);
  await expect(page.getByText(/^Casa García · .* al 25 ene 2026$/).filter({ visible: true })).toBeVisible();
});

test('the week leads to the payroll for who sees it, and says when nothing is missing', async ({ page }) => {
  await enter(page, 'accountant');
  await page.route('**/api/attendance**', (route) => route.fulfill({ json: { days: week, employees: [{ ...jose, days: [], missing: [] }] } }));
  await page.goto('/personal/asistencia');
  await expect(page.getByRole('link', { name: 'Prenómina' })).toHaveAttribute('href', '/personal/nomina');
  await expect(page.getByText('Semana completa.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Semana anterior' }).click();
  await expect(page.getByText('Semana completa.')).toBeVisible();
});

test('a holiday has its name in the week and in the days of the worker, and is corrected', async ({ page }) => {
  await enter(page, 'manager', '2027-01-02T18:00:00Z');
  const sent: Record<string, unknown>[] = [];
  const one = (date: string, day_fraction: string) => ({ id: date, date, version: 1, project_id: garcia.id, project_name: garcia.name, day_fraction, overtime_hours: '0', is_paid: false, is_holiday: true });
  await page.route('**/api/attendance**', (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (route.request().method() === 'PUT') { sent.push(route.request().postDataJSON()); return route.fulfill({ json: { employees: [] } }); }
    if (query.get('employee_id')) return route.fulfill({ json: { name: jose.name, work_hours: '8', totals: { full_days: 0, half_days: 0, absences: 0, holidays: 1, overtime_hours: '0' }, days: [one('2027-01-01', '0')] } });
    if (query.get('date')) return route.fulfill({ json: { employees: [{ ...jose, pays_overtime: true, saved: { ...one('2027-01-01', '0'), entry_time: null, exit_time: null, budget_category_id: null } }] } });
    return route.fulfill({ json: { days: ['2027-01-01', '2027-01-02'], employees: [{ ...jose, days: [one('2027-01-01', '0')], missing: [] }, { ...raul, days: [one('2027-01-01', '1')], missing: [] }] } });
  });
  await page.goto('/personal/asistencia');
  await expect(page.getByRole('button', { name: 'Raúl Gómez, Vie 1: Festivo trabajado. Corregir' })).toBeVisible();
  await page.getByRole('button', { name: 'José Martínez, Vie 1: Festivo. Corregir' }).click();
  const dialog = page.getByRole('dialog', { name: 'Corregir asistencia' });
  await expect(dialog.getByLabel('Festivo')).toBeChecked();
  await expect(dialog.getByLabel('No trabajó')).toBeChecked();
  await dialog.getByLabel('Medio').check();
  await dialog.getByLabel('Motivo').fill('Vino medio día');
  expect(await violations(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog).toHaveCount(0);
  expect(sent[0]).toMatchObject({ date: '2027-01-01', entries: [{ day_fraction: '0.5', is_holiday: true }] });
  await page.goto(`/personal/${jose.employee_id}/asistencia`);
  await expect(page.getByRole('img', { name: 'Festivo' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Totales' })).toContainText('Festivos1');
});

test('the week says who goes over the limits and on which days, and that a Sunday needs the accountant', async ({ page }) => {
  await enter(page, 'manager', '2027-01-11T18:00:00Z');
  const one = (date: string, overtime_hours: string) => ({ id: date, date, version: 1, day_fraction: '1', overtime_hours, is_paid: false });
  const days = Array.from({ length: 7 }, (_, i) => `2027-01-${String(i + 4).padStart(2, '0')}`);
  const warnings = [{ code: 'overtime_day', date: '2027-01-04' }, { code: 'overtime_day', date: '2027-01-05' }, { code: 'overtime_week', date: '2027-01-04', most: 13 }];
  let isSundayWorked = true;
  await page.route('**/api/attendance**', (route) => route.fulfill({ json: { days, employees: [{ ...jose, days: [one('2027-01-04', '5'), one('2027-01-05', '9'), ...(isSundayWorked ? [one('2027-01-10', '0')] : [])], missing: [], warnings }, { ...raul, days: [one('2027-01-04', '0')], missing: [] }] } }));
  await page.goto('/personal/asistencia');
  await page.getByRole('button', { name: 'Semana anterior' }).click();
  await expect(page.getByText('José Martínez pasa de 4 horas extra en un día (Lun 4 y Mar 5) y 13 horas extra en la semana.')).toBeVisible();
  await expect(page.getByText('Cuentan las horas de todas sus obras. Son avisos: lo que se trabajó se paga.')).toBeVisible();
  await expect(page.getByText(/^Raúl Gómez pasa/)).toHaveCount(0);
  await expect(page.getByText('Hay trabajo en domingo.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  isSundayWorked = false;
  await page.reload();
  await page.getByRole('button', { name: 'Semana anterior' }).click();
  await expect(page.getByText(/^José Martínez pasa/)).toBeVisible();
  await expect(page.getByText('Hay trabajo en domingo.')).toHaveCount(0);
});
