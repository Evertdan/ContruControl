import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const garcia = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García' };
const jose = { id: '20000000-0000-4000-8000-000000000001', name: 'José Martínez', kind: 'site', category: 'Oficial albañil', daily_wage_cents: 400_00, work_hours: '8', lunch_hours: '1', pays_overtime: true, overtime_rate_cents: 50_00, phone: '7715550121', status: 'active', terminated_on: null, version: 1, projects: [garcia] };
const laura = { ...jose, id: '20000000-0000-4000-8000-000000000002', name: 'Laura Vega', kind: 'office', category: 'Contadora', status: 'unavailable', projects: [] };
const list = { next_cursor: null, counts: { active: 2, inactive: 1 }, categories: { site: ['Ayudante', 'Yesero'], office: ['Contadora'] } };

async function enter(page: Page, role = 'manager') {
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [garcia], next_cursor: null } }));
}
const worked = { name: 'José Martínez', work_hours: '8', totals: { full_days: 12, half_days: 1, absences: 0, overtime_hours: '6' }, days: [] };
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
  await expect(seen(page, 'No disponible')).toBeVisible();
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
  await page.getByLabel('Horas de jornada').fill('8,5');
  await page.getByLabel('Horas de comida').fill('0,5');
  await page.getByLabel('Obra', { exact: true }).selectOption('Casa García');
  await save();
  await page.waitForURL('**/personal');
  expect(sent[0]).toMatchObject({ daily_wage_cents: null, pays_overtime: false, project_ids: [] });
  expect(sent[1]).toEqual({ id: sent[0]!.id, name: 'Hugo Ramírez', kind: 'site', category: 'Yesero', work_hours: '8.5', lunch_hours: '0.5', phone: '', wage_includes_rest: null, trade: '', daily_wage_cents: 350_50, pays_overtime: true, overtime_rate_cents: 45_00, project_ids: [garcia.id] });
});

/** The record of one worker that changes with what is sent. */
async function openOne(page: Page) {
  await enter(page);
  const phone = { worker: { ...jose } as object, sent: [] as unknown[] };
  await page.route(`**/api/employees/${jose.id}`, (route) => route.fulfill({ json: phone.worker }));
  await page.route('**/api/employees?*', (route) => route.fulfill({ json: { ...list, data: [jose] } }));
  await page.route('**/api/attendance?*', (route) => route.fulfill({ json: worked }));
  await page.route('**/payslips?*', (route) => route.fulfill({ json: { next_cursor: null, data: [{ id: 'r2', starts_on: '2026-01-13', ends_on: '2026-01-27', net_cents: 5_100_00, paid_on: null, is_signed: false }, { id: 'r1', starts_on: '2026-01-05', ends_on: '2026-01-12', net_cents: 2_800_00, paid_on: '2026-01-12', is_signed: true }] } }));
  await page.route('**/api/salary-advances?*', (route) => route.fulfill({ json: { data: [], next_cursor: null, pending_cents: 200_00, earned_cents: 5_500_00 } }));
  await page.route(`**/api/employees/${jose.id}/status`, (route) => {
    const change = route.request().postDataJSON();
    phone.sent.push(change);
    if (change.last_day === '2026-01-05') return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa el cambio de estado.', fields: { last_day: 'José Martínez tiene pase de lista después de ese día. Corrige la fecha o la lista.' } } } });
    phone.worker = { ...phone.worker, status: change.status, terminated_on: change.last_day ?? null };
    return route.fulfill({ json: phone.worker });
  });
  await page.goto(`/personal/${jose.id}`);
  return phone;
}

test('the record says what is owed, and leaving asks for the last day', async ({ page, isMobile }) => {
  const asked: string[] = [];
  page.on('request', (request) => { if (/api\/(salary-advances\?.*state=open|attendance\?)/.test(request.url())) asked.push(new URL(request.url()).pathname); });
  const phone = await openOne(page);
  await expect(seen(page, '$5,300.00')).toBeVisible();
  await expect(page.getByText('771 555 0121')).toBeVisible();
  const region = (name: RegExp | string) => page.getByRole('region', { name, exact: typeof name === 'string' });
  if (isMobile) {
    for (const text of ['Días completos12', 'Medios días1', 'Horas extra6']) await expect(region(/^Del \d+/)).toContainText(text);
    await expect(seen(page, '$50.00')).toBeVisible();
    await expect(region(/^Días del \d+/)).toHaveCount(0);
  } else {
    await expect(region('Sueldo por día')).toContainText('$400.00Hora extra $50.00');
    await expect(region(/^Días del \d+ (\w+ )?al \d+ \w+$/)).toContainText('12.512 completos, 1 medio, 6 horas extra');
    await expect(region('Por pagar')).toContainText('$5,300.00Días sin pagar $5,500.00, adelantos por descontar $200.00');
    await expect(region(/^Del \d+/)).toHaveCount(0);
    await expect(seen(page, '$400.00')).toHaveCount(1);
  }
  expect(asked.sort()).toEqual(['/api/attendance', '/api/salary-advances']);
  const receipts = page.getByRole('table', { name: 'Recibos' });
  await expect(receipts.getByRole('link', { name: '5 ene 2026 al 12 ene 2026' })).toHaveAttribute('href', '/personal/nomina/recibo/r1');
  for (const text of ['$2,800.00', '12 ene 2026', 'Firmado', 'Pendiente', 'Por firmar']) await expect(receipts.getByText(text, { exact: true })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Dar de baja' }).click();
  const dialog = page.getByRole('dialog', { name: 'Dar de baja' });
  await expect(dialog).toContainText('José deja de aparecer en el pase de lista. Su historial y recibos se conservan. Le debes $5,300.00.');
  expect(await violations(page)).toEqual([]);
  await dialog.getByLabel('Último día').fill('2026-01-05');
  await dialog.getByRole('button', { name: 'Dar de baja' }).click();
  await expect(dialog).toContainText('tiene pase de lista después de ese día');
  await dialog.getByLabel('Último día').fill('2026-01-24');
  await dialog.getByRole('button', { name: 'Dar de baja' }).click();
  await expect(page.getByText('Trabajó hasta el 24 ene 2026.')).toBeVisible();
  await page.getByRole('button', { name: 'Reingresar' }).click();
  await expect(page.getByText('Trabajó hasta')).toHaveCount(0);
  await page.getByRole('button', { name: 'Cambiar estado' }).click();
  // Never why: health is sensitive.
  await expect(page.getByRole('dialog').locator('.cc-choice')).toHaveText(['Activo', 'En descanso', 'No disponible']);
  await page.getByLabel('En descanso').check();
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('En descanso')).toBeVisible();
  expect(phone.sent).toEqual([{ status: 'terminated', last_day: '2026-01-05' }, { status: 'terminated', last_day: '2026-01-24' }, { status: 'active' }, { status: 'resting' }]);
});

test('what is owed says that it may rise while nobody said if the wage includes the rest', async ({ page }) => {
  await openOne(page);
  const note = 'Lo ganado puede subir: falta decir si el sueldo incluye el descanso.';
  await expect(page.getByText(note)).toHaveCount(0);
  await page.route('**/api/salary-advances?*', (route) => route.fulfill({ json: { data: [], next_cursor: null, pending_cents: 0, earned_cents: 400_00, needs_rest_answer: true } }));
  await page.reload();
  await expect(page.getByText(note).filter({ visible: true })).toBeVisible();
  await page.getByRole('button', { name: 'Dar de baja' }).click();
  await expect(page.getByRole('dialog', { name: 'Dar de baja' })).toContainText(`Le debes $400.00. ${note}`);
  // A manager reads what is owed, and only who keeps the books gives an advance.
  await enter(page, 'accountant');
  await page.goto(`/personal/${jose.id}`);
  await page.getByRole('button', { name: 'Registrar adelanto' }).click();
  await expect(page.getByRole('dialog', { name: 'Registrar adelanto' })).toContainText(`Lleva ganado $400.00 en días sin pagar. ${note}`);
  expect(await violations(page)).toEqual([]);
});

test('a worker who owes is said so, with one day and one hour', async ({ page, isMobile }) => {
  await openOne(page);
  await page.route('**/api/attendance?*', (route) => route.fulfill({ json: { ...worked, totals: { full_days: 1, half_days: 0, absences: 0, overtime_hours: '1' } } }));
  await page.route('**/api/salary-advances?*', (route) => route.fulfill({ json: { data: [], next_cursor: null, pending_cents: 500_00, earned_cents: 400_00 } }));
  await page.reload();
  await expect(seen(page, 'Te debe')).toBeVisible();
  await expect(seen(page, '$100.00')).toBeVisible();
  if (!isMobile) await expect(page.getByRole('region', { name: /^Días del/ })).toContainText('11 completo, 0 medios, 1 hora extra');
  expect(await violations(page)).toEqual([]);
});

test('a resident reads the record without money nor changes', async ({ page }) => {
  await enter(page, 'resident');
  let asked = 0;
  const { daily_wage_cents: _, overtime_rate_cents: __, ...shown } = jose;
  await page.route(`**/api/employees/${jose.id}`, (route) => route.fulfill({ json: shown }));
  await page.route('**/api/salary-advances?*', (route) => { asked += 1; return route.abort(); });
  await page.route('**/api/attendance?*', (route) => route.fulfill({ json: worked }));
  await page.goto(`/personal/${jose.id}`);
  await expect(page.getByText('771 555 0121')).toBeVisible();
  await expect(page.getByText(/Sueldo por día|Por pagar|\$/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Editar' })).toHaveCount(0);
  expect(asked).toBe(0);
});

test('editing sends every field with the version, and shows who changed it first', async ({ page }) => {
  await openOne(page);
  let sent: unknown;
  await page.route(`**/api/employees/${jose.id}`, (route) => {
    if (route.request().method() === 'GET') return route.fallback();
    sent = route.request().postDataJSON();
    return route.fulfill({ status: 409, json: { error: { code: 'VERSION_CONFLICT', message: 'Alguien cambió a este trabajador. Revisa los datos actuales.' } } });
  });
  await page.getByRole('link', { name: 'Editar' }).click();
  await page.waitForURL('**/editar'); // the record names a figure like the field
  await page.getByLabel('Sueldo por día').fill('420');
  await page.getByLabel('Paga horas extra').uncheck();
  await page.getByRole('button', { name: 'Guardar cambios' }).filter({ visible: true }).click();
  await expect(page.getByRole('button', { name: 'Ver los datos actuales' })).toBeVisible();
  expect(sent).toEqual({ name: 'José Martínez', kind: 'site', category: 'Oficial albañil', work_hours: '8', lunch_hours: '1', phone: '771 555 0121', wage_includes_rest: null, trade: '', daily_wage_cents: 420_00, pays_overtime: false, overtime_rate_cents: null, wage_from: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), version: 1 });
});

test('a manager without receipts in their projects is not told that the worker has none', async ({ page }) => {
  await openOne(page);
  await page.route('**/payslips?*', (route) => route.fulfill({ json: { data: [], next_cursor: null } }));
  await page.reload();
  await expect(page.getByRole('region', { name: 'Recibos' }).getByText('No hay recibos de tus obras.')).toBeVisible();
});
