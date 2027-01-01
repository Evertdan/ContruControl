import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const garcia = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García', status: 'active' };
const walls = { id: '40000000-0000-4000-8000-000000000001', name: 'Albañilería' };
const person = (last: number, name: string, category: string, pays_overtime = false, status = 'active') => ({ employee_id: `20000000-0000-4000-8000-00000000000${last}`, name, category, pays_overtime, status });
const [jose, miguel, raul] = [person(1, 'José Martínez', 'Oficial albañil', true), person(2, 'Miguel Torres', 'Ayudante'), person(3, 'Raúl Gómez', 'Ayudante')];
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);
const save = (page: Page) => page.getByRole('button', { name: 'Guardar lista' }).filter({ visible: true }).click();
const day = (page: Page, name: string, label: string) => page.getByRole('group', { name }).getByRole('button', { name: label });

/** A resident with the crew downloaded. `saved` are the days that the server already has. */
async function open(page: Page, saved: object[] = [], employees = [jose, miguel, raul], today = '2026-01-28', more: [string, { id: string }][] = []) {
  await page.clock.setFixedTime(new Date(`${today}T18:00:00Z`));
  const phone = { isOffline: false, sent: [] as { date: string; reason: string | null; entries: Record<string, unknown>[] }[], answer: { status: 'applied' } as object, confirmed: [] as object[] };
  const records = [['project', garcia], ['budget', { id: garcia.id, categories: [walls], items: [] }], ['crew', { id: garcia.id, employees }], ...saved.map((one) => ['attendance', one]), ...more] as [string, { id: string }][];
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'resident', project_ids: [garcia.id], limits: {} } } }));
  await page.route('**/api/sync/pull**', (route) => (phone.isOffline ? route.abort() : route.fulfill({ json: { changes: records.map(([type, record]) => ({ type, id: record.id, operation: 'upsert', record })), next_cursor: 'c1', has_more: false, project_ids: [garcia.id], is_first: true } })));
  await page.route('**/api/sync/push', (route) => {
    if (phone.isOffline) return route.abort();
    const { operations } = route.request().postDataJSON();
    phone.sent.push(...operations.map(({ payload }: { payload: object }) => payload));
    return route.fulfill({ json: { results: operations.map(({ id, payload }: { id: string; payload: { id: string } }) => ({ id, record: { id: payload.id, version: 1 }, ...phone.answer })) } });
  });
  await page.route('**/api/attendance?*', (route) => route.fulfill({ json: { employees: phone.confirmed } }));
  await page.goto('/personal/lista');
  await expect(page.getByRole('group', { name: 'José Martínez' })).toBeVisible();
  return phone;
}

test('one touch marks everybody, and the list waits in the phone until there is a signal', async ({ page }) => {
  const phone = await open(page);
  await expect(page.getByRole('status').filter({ hasText: 'presentes' })).toHaveText('0 de 3 presentes');
  phone.isOffline = true;
  await page.getByRole('button', { name: 'Todos completos' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'presentes' })).toHaveText('3 de 3 presentes');
  await day(page, 'Raúl Gómez', 'Falta').click();
  await day(page, 'Miguel Torres', 'Medio').click();
  // Each answer is read whole, also on a phone.
  for (const label of ['Completo', 'Medio', 'Falta']) expect(await day(page, 'Miguel Torres', label).evaluate((button) => button.scrollWidth <= button.clientWidth), label).toBe(true);
  await expect(page.getByText(/\$/)).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  await save(page);
  await expect(page.getByText('Guardada en este dispositivo')).toBeVisible();
  await page.getByRole('button', { name: 'Ver la lista' }).click();
  await expect(day(page, 'Raúl Gómez', 'Falta')).toHaveAttribute('aria-pressed', 'true');
  phone.isOffline = false;
  await day(page, 'Raúl Gómez', 'Medio').click();
  await save(page);
  await expect(page.getByText('Lista guardada')).toBeVisible();
  // The second list took the place of the first one, so the server only gets one.
  expect(phone.sent).toHaveLength(1);
  expect(phone.sent[0]!.entries.map(({ day_fraction }) => day_fraction).sort()).toEqual(['0.5', '0.5', '1']);
});

test('a phone that does not know who is active says so, and marks nobody by itself', async ({ page }) => {
  await open(page, [], [{ ...jose, status: undefined as unknown as string }]);
  await page.getByRole('button', { name: 'Todos completos' }).click();
  await expect(page.getByText('Faltan datos del personal.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'José Martínez' }).locator('[aria-pressed=true]')).toHaveCount(0);
});

test('one touch changes nobody who is marked, and leaves out who is not working', async ({ page }) => {
  const [rosa, ana, luis] = [person(4, 'Rosa Díaz', 'Ayudante', false, 'resting'), person(5, 'Ana Ruiz', 'Fierrero', false, 'unavailable'), person(6, 'Luis Vega', 'Ayudante')];
  const half = { id: 'd6', ...luis, project_id: garcia.id, work_date: '2026-01-24', version: 3, day_fraction: '0.5', overtime_hours: '0', entry_time: null, exit_time: null, budget_category_id: null, is_paid: false };
  const phone = await open(page, [half], [jose, miguel, raul, rosa, ana, luis]);
  await page.getByLabel('Fecha').fill('2026-01-24');
  await expect(day(page, 'Luis Vega', 'Medio')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('listitem').filter({ hasText: 'Ana Ruiz' })).toContainText('Fierrero · no disponible');
  await expect(page.getByRole('listitem').filter({ hasText: 'Rosa Díaz' })).toContainText('Ayudante · en descanso');
  await day(page, 'José Martínez', 'Medio').click();
  await page.getByText('Horas extra y partida').click();
  await page.getByLabel('Horas extra', { exact: true }).fill('2');
  await day(page, 'Raúl Gómez', 'Falta').click();
  const everybody = page.getByRole('button', { name: 'Todos completos' });
  await everybody.click();
  for (const [name, label] of [['José Martínez', 'Medio'], ['Raúl Gómez', 'Falta'], ['Luis Vega', 'Medio'], ['Miguel Torres', 'Completo']] as const) await expect(day(page, name, label), name).toHaveAttribute('aria-pressed', 'true');
  for (const name of ['Rosa Díaz', 'Ana Ruiz']) await expect(page.getByRole('group', { name }).locator('[aria-pressed=true]')).toHaveCount(0);
  await expect(page.getByLabel('Horas extra', { exact: true })).toHaveValue('2');
  await everybody.click();
  await expect(page.getByText('No queda personal activo sin marcar.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  // Whoever came anyway is marked by hand.
  await day(page, 'Ana Ruiz', 'Completo').click();
  await save(page);
  await expect(page.getByText('Lista guardada')).toBeVisible();
  expect(phone.sent[0]!.entries.map(({ employee_id, day_fraction, overtime_hours }) => [employee_id, day_fraction, overtime_hours]).sort()).toEqual([[jose, '0.5', '2'], [miguel, '1', '0'], [raul, '0', '0'], [ana, '1', '0']].map(([one, ...rest]) => [(one as typeof jose).employee_id, ...rest]));
});

test('extra hours and a category are optional, and only for who has them', async ({ page }) => {
  const phone = await open(page);
  await save(page);
  await expect(page.getByText('Marca al menos a una persona antes de guardar.')).toBeVisible();
  await day(page, 'José Martínez', 'Completo').click();
  await expect(page.getByText('Falta marcar a 2 personas. Puedes guardar y completarla después.')).toBeVisible();
  await page.getByText('Horas extra y partida').click();
  await page.getByLabel('Horas extra', { exact: true }).fill('20');
  await save(page);
  await expect(page.getByText('Escribe las horas extra, hasta 16.')).toBeVisible();
  await page.getByLabel('Horas extra', { exact: true }).fill('2,5');
  await page.getByLabel('Partida (opcional)').selectOption('Albañilería');
  await day(page, 'Miguel Torres', 'Completo').click();
  await expect(page.getByLabel('Horas extra', { exact: true })).toHaveCount(1);
  await save(page);
  await expect(page.getByText('Lista guardada')).toBeVisible();
  expect(phone.sent[0]!.entries).toEqual([
    { employee_id: jose.employee_id, version: null, day_fraction: '1', overtime_hours: '2.5', entry_time: null, exit_time: null, budget_category_id: walls.id },
    { employee_id: miguel.employee_id, version: null, day_fraction: '1', overtime_hours: '0', entry_time: null, exit_time: null, budget_category_id: null },
  ]);
});

test('correcting a day that is over asks why, and a paid day does not change', async ({ page }) => {
  const entry = { project_id: garcia.id, work_date: '2026-01-24', version: 3, day_fraction: '1', overtime_hours: '0', entry_time: null, exit_time: null, budget_category_id: null };
  const phone = await open(page, [{ id: 'd1', ...jose, ...entry, is_paid: true }, { id: 'd2', ...miguel, ...entry, is_paid: false }]);
  await page.getByLabel('Fecha').fill('2026-01-24');
  await expect(day(page, 'José Martínez', 'Falta')).toBeDisabled();
  await expect(page.getByText('Ya está pagado')).toBeVisible();
  await day(page, 'Raúl Gómez', 'Completo').click();
  await expect(page.getByLabel('Motivo de la corrección')).toHaveCount(0);
  await day(page, 'Miguel Torres', 'Falta').click();
  await save(page);
  await expect(page.getByText('Escribe por qué corriges ese día.')).toBeVisible();
  await page.getByLabel('Motivo de la corrección').fill('Se fue temprano');
  await save(page);
  await expect(page.getByText('Lista guardada')).toBeVisible();
  expect(phone.sent[0]).toMatchObject({ date: '2026-01-24', reason: 'Se fue temprano' });
  expect(phone.sent[0]!.entries.map(({ version }) => version).sort()).toEqual([3, null]);
});

test('a day that is paid for everybody offers nothing to save', async ({ page }) => {
  const entry = { project_id: garcia.id, work_date: '2026-01-24', version: 1, day_fraction: '1', overtime_hours: '0', budget_category_id: null, entry_time: null, exit_time: null, is_paid: true };
  await open(page, [jose, miguel, raul].map((one, index) => ({ id: `d${index}`, ...one, ...entry })));
  await page.getByLabel('Fecha').fill('2026-01-24');
  await expect(page.getByRole('status').filter({ hasText: 'presentes' })).toHaveText('3 de 3 presentes');
  for (const name of ['Guardar lista', 'Todos completos']) await expect(page.getByRole('button', { name }).filter({ visible: true })).toHaveCount(0);
});

test('two lists of the same day are compared, and each difference has a choice', async ({ page }) => {
  const phone = await open(page);
  const saved = { version: 4, day_fraction: '0.5', overtime_hours: '0', entry_time: null, exit_time: null, budget_category_id: null };
  phone.answer = { status: 'conflict', error: { code: 'VERSION_CONFLICT', message: 'Otra persona pasó lista ese día.' }, current: { employees: [{ ...raul, saved }, { ...miguel, saved: { ...saved, day_fraction: '1' } }], authors: { [raul.employee_id]: { name: 'María Ruiz', at: '2026-01-26T18:40:00Z' } } } };
  await day(page, 'Raúl Gómez', 'Falta').click();
  await day(page, 'Miguel Torres', 'Completo').click();
  await save(page);
  await expect(page.getByText('Alguien más pasó lista ese día')).toBeVisible();
  await page.goto('/pendientes');
  await page.getByRole('link', { name: /^Comparar/ }).click();
  await expect(page.getByText('Tú y María Ruiz pasaron lista el mismo día. Elige cuál vale para cada diferencia.')).toBeVisible();
  await expect(page.getByText('La otra persona coincide')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  const decide = page.getByRole('button', { name: 'Guardar decisión' }).filter({ visible: true });
  await decide.click();
  await expect(page.getByText('Elige cuál vale para cada persona.')).toBeVisible();
  await page.getByRole('radio', { name: /Medio día/ }).check();
  phone.answer = { status: 'applied' };
  await decide.click();
  await page.waitForURL('**/pendientes');
  await expect(page.getByText('Todo está al día')).toBeVisible();
  const last = phone.sent.at(-1)!;
  expect(last.reason).toBe('Comparó las dos listas.');
  expect(last.entries.find(({ employee_id }) => employee_id === raul.employee_id)).toMatchObject({ day_fraction: '0.5', version: 4 });
});

test('from 2027 a day can be a holiday, worked or not, and it waits without a signal like the rest', async ({ page }) => {
  const phone = await open(page, [], [jose, miguel, raul], '2027-01-02');
  await page.getByLabel('Fecha').fill('2026-12-31');
  await expect(page.getByLabel(/^Festivo/)).toHaveCount(0);
  await page.getByLabel('Fecha').fill('2027-01-01');
  phone.isOffline = true;
  const holiday = (name: string) => page.getByLabel(`Festivo, ${name}`);
  await holiday('José Martínez').check();
  await expect(day(page, 'José Martínez', 'No trabajó')).toHaveAttribute('aria-pressed', 'true');
  await day(page, 'Miguel Torres', 'Completo').click();
  await holiday('Miguel Torres').check();
  await expect(day(page, 'Miguel Torres', 'Completo')).toHaveAttribute('aria-pressed', 'true');
  await day(page, 'Raúl Gómez', 'Falta').click();
  await expect(page.getByRole('status').filter({ hasText: 'presentes' })).toHaveText('1 de 3 presentes');
  expect(await day(page, 'José Martínez', 'No trabajó').evaluate((button) => button.scrollWidth <= button.clientWidth)).toBe(true);
  // Anybody has extra hours, also who had none before.
  await page.getByText('Horas extra y partida').click();
  await page.getByLabel('Horas extra', { exact: true }).fill('2');
  expect(await violations(page)).toEqual([]);
  await save(page);
  await expect(page.getByText('Guardada en este dispositivo')).toBeVisible();
  await page.reload();
  await page.getByLabel('Fecha').fill('2027-01-01');
  await expect(holiday('José Martínez')).toBeChecked();
  phone.isOffline = false;
  await day(page, 'Raúl Gómez', 'Medio').click();
  await save(page);
  await expect(page.getByText('Lista guardada')).toBeVisible();
  expect(phone.sent.at(-1)!.entries.map(({ employee_id, day_fraction, overtime_hours, is_holiday = false }) => [employee_id, day_fraction, overtime_hours, is_holiday]).sort()).toEqual([[jose.employee_id, '0', '0', true], [miguel.employee_id, '1', '2', true], [raul.employee_id, '0.5', '0', false]]);
});

test('two lists that only disagree about the holiday are compared by its name', async ({ page }) => {
  const phone = await open(page, [], [jose, miguel, raul], '2027-01-01');
  phone.answer = { status: 'conflict', error: { code: 'VERSION_CONFLICT', message: 'Otra persona pasó lista ese día.' }, current: { employees: [{ ...raul, saved: { version: 4, day_fraction: '0', overtime_hours: '0', entry_time: null, exit_time: null, budget_category_id: null, is_holiday: true } }], authors: {} } };
  await day(page, 'Raúl Gómez', 'Falta').click();
  await page.getByLabel('Festivo, Raúl Gómez').check();
  await page.getByLabel('Festivo, Raúl Gómez').uncheck();
  await save(page);
  await page.getByRole('link', { name: 'Comparar listas' }).click();
  await expect(page.getByRole('radio', { name: /Falta/ })).toBeVisible();
  await page.getByRole('radio', { name: /Festivo/ }).check();
  phone.answer = { status: 'applied' };
  await page.getByRole('button', { name: 'Guardar decisión' }).filter({ visible: true }).click();
  await page.waitForURL('**/pendientes');
  await expect.poll(() => phone.sent.at(-1)!.entries[0]).toMatchObject({ day_fraction: '0', is_holiday: true, version: 4 });
});

const company: [string, { id: string }] = ['company', { id: 'a', schedule: { monday_hours: '8', tuesday_hours: '8', wednesday_hours: '8', thursday_hours: '8', friday_hours: '8', saturday_hours: '6', sunday_hours: '0' }, overtime_limits: [{ starts_on: '2027-01-01', double_hours: 9, triple_hours: 4 }] } as { id: string }];

test('the list warns without a signal of what goes over the limits, saves it anyway, and the server confirms it', async ({ page }) => {
  const day4 = (date: string, overtime_hours: string, project_id = garcia.id) => ({ id: date, ...jose, project_id, work_date: date, version: 1, day_fraction: '1', overtime_hours, entry_time: null, exit_time: null, budget_category_id: null, is_paid: false });
  const phone = await open(page, [day4('2027-01-04', '4'), day4('2027-01-05', '4', 'nave'), day4('2027-01-06', '3'), day4('2027-01-07', '1')], [jose, miguel, raul], '2027-01-08', [company]);
  phone.isOffline = true;
  const warning = page.getByRole('listitem').filter({ hasText: 'José Martínez' }).getByRole('status');
  await day(page, 'José Martínez', 'Completo').click();
  await expect(warning).toHaveCount(0);
  await page.getByText('Horas extra y partida').click();
  await page.getByLabel('Horas extra', { exact: true }).fill('2');
  await expect(warning).toHaveText('Pasa de 4 días con horas extra en la semana y 13 horas extra en la semana. Puedes guardar: lo que se trabajó se paga.');
  await page.getByLabel('Horas extra', { exact: true }).fill('4,5');
  await expect(warning).toContainText('Pasa de 4 horas extra en el día, 12 horas de trabajo en el día, 4 días con horas extra en la semana y 13 horas extra en la semana.');
  expect(await violations(page)).toEqual([]);
  await save(page);
  await expect(page.getByText('Guardada en este dispositivo')).toBeVisible();
  // The day before, the warning counts what waits in this phone.
  await page.getByRole('button', { name: 'Ver la lista' }).click();
  await page.getByLabel('Fecha').fill('2027-01-07');
  await expect(warning).toContainText('Pasa de 4 días con horas extra');
  await page.getByLabel('Fecha').fill('2027-01-08');
  phone.isOffline = false;
  // What only the server knows, like the hours in a project that is not in this phone.
  phone.confirmed = [{ ...miguel, saved: null, warnings: [{ code: 'overtime_day', date: '2027-01-08' }] }, { ...raul, saved: null }];
  await day(page, 'Miguel Torres', 'Completo').click();
  await save(page);
  await expect(page.getByText('Lista guardada')).toBeVisible();
  await expect(page.getByText('Miguel Torres pasa de 4 horas extra en el día.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  expect(phone.sent.at(-1)!.entries.find(({ employee_id }) => employee_id === jose.employee_id)).toMatchObject({ overtime_hours: '4.5' });
});

test('work on a Sunday from 2027 asks for the accountant', async ({ page }) => {
  await open(page, [], [jose, miguel, raul], '2027-01-11', [company]);
  const notice = page.getByText('Hay trabajo en domingo. Debe revisarlo el contador: lleva 25 % más y, si era el día de descanso, también un pago doble. La app no lo calcula.');
  await page.getByLabel('Fecha').fill('2027-01-10');
  await day(page, 'José Martínez', 'Falta').click();
  await expect(notice).toHaveCount(0);
  await day(page, 'José Martínez', 'Medio').click();
  await expect(notice).toBeVisible();
  for (const date of ['2027-01-09', '2026-12-27']) {
    await page.getByLabel('Fecha').fill(date);
    await day(page, 'José Martínez', 'Completo').click();
    await expect(notice).toHaveCount(0);
  }
});
