import { expect, type Locator, type Page, test } from '@playwright/test';
import { legible as violations } from './legible';

const garcia = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García' };
const period = { id: 'a0000000-0000-4000-8000-000000000001', version: 1, project_id: garcia.id, project_name: garcia.name, starts_on: '2026-01-13', ends_on: '2026-01-27', status: 'draft' };
const pay = (more = {}) => ({ full_days: 12, half_days: 1, overtime_hours: '6', gross_cents: 5_300_00, deductions_cents: 0, net_cents: 5_300_00, pending_advances_cents: 0, ...more });
const slip = (last: number, name: string, more = {}) => ({ id: null as string | null, employee_id: `20000000-0000-4000-8000-00000000000${last}`, name, category: 'Albañil', missing_days: [] as string[], pay: pay() as ReturnType<typeof pay> | null, signed_at: null as string | null, paid_at: null as string | null, ...more });
const jose = slip(1, 'José Martínez');
const miguel = slip(2, 'Miguel Torres', { pay: pay({ full_days: 10, half_days: 3, overtime_hours: '0', gross_cents: 4_025_00, deductions_cents: 500_00, net_cents: 3_525_00 }) });
const pedro = slip(3, 'Pedro Sánchez', { pay: null, missing_days: ['2026-01-24'] });
const totalOf = (employees: ReturnType<typeof slip>[]) => employees.reduce((all, one) => all + (one.pay?.net_cents ?? 0), 0);
/** What a badge is wider than what it says: only its own padding. */
const slack = (badge: Locator) => badge.evaluate((one) => {
  const words = document.createRange();
  words.selectNodeContents(one);
  return one.getBoundingClientRect().width - words.getBoundingClientRect().width;
});
const seen = (page: Page, text: string) => page.getByText(text, { exact: true }).filter({ visible: true });

async function open(page: Page, employees: ReturnType<typeof slip>[], path = `/${period.id}`, role = 'accountant') {
  const server = { payroll: { ...period, employees, net_cents: totalOf(employees), seen: 'lo que se vio' }, conflict: '', sent: [] as { method: string; path: string; body: Record<string, unknown> }[] };
  await page.clock.setFixedTime(new Date('2026-01-28T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [garcia], next_cursor: null } }));
  await page.route('**/api/payroll-periods?*', (route) => {
    const status = new URL(route.request().url()).searchParams.get('status');
    return route.fulfill({ json: { data: [{ ...period, people: null, net_cents: null }, { ...period, id: 'b', project_name: null, status: 'paid', people: 2, net_cents: 9_325_00 }].filter((one) => !status || one.status === status), next_cursor: null } });
  });
  await page.route(/\/api\/payroll-periods(\/[^?]*)?$/, (route) => {
    const [method, { pathname }] = [route.request().method(), new URL(route.request().url())];
    if (method !== 'GET') server.sent.push({ method, path: pathname, body: route.request().postDataJSON() });
    if (pathname.endsWith('/close') && server.conflict) {
      const message = server.conflict;
      server.conflict = '';
      return route.fulfill({ status: 409, json: { error: { code: 'VERSION_CONFLICT', message } } });
    }
    if (pathname.endsWith('/close')) Object.assign(server.payroll, { status: 'closed', version: 2, employees: server.payroll.employees.map((one) => ({ ...one, id: `r-${one.name.split(' ')[0]}` })) });
    if (pathname.endsWith('/cancel')) Object.assign(server.payroll, { status: 'cancelled' });
    return route.fulfill({ status: method === 'POST' ? 201 : 200, json: server.payroll });
  });
  await page.goto(`/personal/nomina${path}`);
  return server;
}

test('the periods are listed by state, and a new one takes the usual dates', async ({ page }) => {
  const server = await open(page, [jose], '');
  await expect(seen(page, 'Todas las obras')).toBeVisible();
  await expect(seen(page, '$9,325.00')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Por cerrar' }).click();
  await expect(seen(page, '$9,325.00')).toHaveCount(0);
  await page.getByRole('button', { name: 'Nueva prenómina' }).filter({ visible: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Elegir periodo' });
  await sheet.getByRole('button', { name: 'Quincena pasada' }).click();
  await expect(sheet.getByLabel('Desde')).toHaveValue('2026-01-01');
  await expect(sheet.getByLabel('Hasta')).toHaveValue('2026-01-15');
  await sheet.getByLabel('Obra').selectOption(garcia.name);
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Calcular' }).click();
  await expect(page).toHaveURL(new RegExp(`/personal/nomina/${period.id}$`));
  expect(server.sent[0]!.body).toMatchObject({ starts_on: '2026-01-01', ends_on: '2026-01-15', project_id: garcia.id });
});

test('a draft shows what each person is paid and which lists are missing', async ({ page, isMobile }) => {
  const server = await open(page, [jose, miguel, pedro]);
  await expect(page.getByText('2 de 3 personas con todos sus días').filter({ visible: true })).toBeVisible();
  await expect(page.getByText('A 1 persona le falta asistencia.')).toBeVisible();
  await expect(page.getByText(/domingo/)).toHaveCount(0);
  for (const text of ['$5,300.00', '$3,525.00', '$500.00', 'Sin calcular', 'Falta la lista del 24 ene 2026']) await expect(seen(page, text).first()).toBeVisible();
  await expect(page.getByText('Antes de impuestos y cuotas. No sustituye la nómina timbrada (CFDI)', { exact: true })).toBeVisible();
  // One button to complete the lists: beside the title of a desktop, and in the notice of a phone.
  await expect(page.getByRole('link', { name: /^Completar/ })).toHaveText(isMobile ? 'Completar listas' : 'Completar asistencia');
  await expect(page.getByRole('button', { name: 'Exportar' })).toHaveCount(1);
  // A phone reads one line per person, with what they are paid.
  if (isMobile) {
    await expect(page.getByRole('table')).toHaveCount(0);
    const people = page.getByRole('list', { name: 'Personas' }).getByRole('listitem');
    await expect(people.first()).toContainText('12 días, 1 medio, 6 h extra');
    await expect(people.first()).toContainText('$5,300.00');
    await expect(people.nth(1)).toContainText('10 días, 3 medios');
  }
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Cambiar periodo' }).click();
  await page.getByRole('dialog').getByLabel('Hasta').fill('2026-01-25');
  await page.getByRole('dialog').getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(server.sent[0]).toMatchObject({ method: 'PATCH', body: { version: 1, starts_on: '2026-01-13', ends_on: '2026-01-25', project_id: garcia.id } });
});

test('only who has a day without a list reads «Falta» in the table', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the table of a desktop');
  await open(page, [jose, slip(2, 'Miguel Torres', { pay: null }), pedro]);
  await expect(page.getByRole('row', { name: 'Pedro Sánchez' })).toBeVisible();
  const cells = (name: string) => page.getByRole('row', { name }).getByRole('cell').allInnerTexts();
  expect((await cells('Pedro Sánchez')).slice(1, 6)).toEqual(['Falta', 'Falta', 'Falta', '–', 'Sin calcular']);
  expect((await cells('Miguel Torres')).slice(1, 6)).toEqual(['–', '–', '–', '–', 'Sin calcular']);
  expect((await cells('José Martínez')).slice(1, 4)).toEqual(['12', '1', '6']);
});

test('the export says how many people go out, what they add up to and who goes incomplete', async ({ page }) => {
  // The file leaves out the amount of whoever has a day without a list.
  await open(page, [jose, miguel, pedro, slip(4, 'Raúl Gómez', { missing_days: ['2026-01-25'] })]);
  await page.getByRole('button', { name: 'Exportar' }).click();
  const sheet = page.getByRole('dialog', { name: 'Exportar prenómina' });
  await expect(sheet.getByText('4 personas, $8,825.00. 2 saldrán como incompletas.', { exact: true })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Cancelar' }).click();
  await expect(sheet).toHaveCount(0);
});

test('a draft says which paid days it corrects', async ({ page }) => {
  const difference = { kind: 'overtime_difference', quantity: '1', rate_cents: 120_00, amount_cents: 120_00 };
  await open(page, [slip(1, 'José Martínez', { differences: [{ ...difference, date: '2027-01-05' }, { ...difference, date: '2027-01-06', is_other_project: true }] }), miguel]);
  for (const text of ['Diferencia del 5 ene 2027: $120.00', 'Diferencia del 6 ene 2027, otra obra: $120.00']) await expect(seen(page, text)).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('a payroll names who worked on a Sunday, and that the accountant looks at it', async ({ page }) => {
  await open(page, [slip(1, 'José Martínez', { sundays: ['2027-01-10', '2027-01-17'] }), miguel]);
  await expect(page.getByText('Hay trabajo en domingo. Debe revisarlo el contador: lleva 25 % más y, si era el día de descanso, también un pago doble. La app no lo calcula.')).toBeVisible();
  await expect(seen(page, 'Trabajó en domingo: 10 ene 2027, 17 ene 2027')).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('a draft says what stays of a loan for the next pay, also when less is taken', async ({ page }) => {
  await open(page, [slip(1, 'José Martínez', { pay: pay({ gross_cents: 3_360_00, deductions_cents: 164_64, net_cents: 3_195_36, pending_advances_cents: 835_36 }) }), miguel]);
  await expect(seen(page, 'Le quedan $835.36 de adelantos por descontar')).toBeVisible();
  await page.getByRole('button', { name: 'Descontar $164.64 a José Martínez. Cambiar' }).click();
  const sheet = page.getByRole('dialog', { name: 'Descontar a José Martínez' });
  await expect(sheet.getByText('Hasta $164.64.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await sheet.getByLabel('Descontar de sus adelantos').fill('100');
  await sheet.getByRole('button', { name: 'Aplicar' }).click();
  await expect(seen(page, 'Le quedan $900.00 de adelantos por descontar')).toBeVisible();
});

test('the manager reads it without changing it', async ({ page }) => {
  await open(page, [jose], undefined, 'manager');
  await expect(page.getByText('José Martínez').filter({ visible: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cambiar periodo' })).toHaveCount(0);
});

test('without all the lists it does not close, and says whose are missing', async ({ page }) => {
  const server = await open(page, [jose, pedro]);
  await page.getByRole('button', { name: 'Cerrar periodo' }).filter({ visible: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Cerrar periodo' });
  await expect(sheet.getByText('No se puede cerrar todavía. 1 persona tiene días sin lista.')).toBeVisible();
  await expect(sheet.getByText('Falta la lista del 24 ene 2026')).toBeVisible();
  await expect(sheet.getByRole('link', { name: 'Completar listas' })).toHaveAttribute('href', '/personal/asistencia');
  expect(await violations(page)).toEqual([]);
  expect(server.sent).toEqual([]);
});

test('without an answer about the rest it is calculated, does not close and leads to the answer', async ({ page }) => {
  const server = await open(page, [jose], undefined, 'admin');
  Object.assign(server.payroll, { needs_rest_answer: true });
  await page.reload();
  await expect(seen(page, '$5,300.00').first()).toBeVisible();
  await expect(page.getByText('Falta decir si el sueldo por día ya incluye el descanso. Si no lo incluye, el total sube.')).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar periodo' }).filter({ visible: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Cerrar periodo' });
  await expect(sheet.getByText('No se puede cerrar todavía.')).toBeVisible();
  await expect(sheet.getByRole('link', { name: 'Jornada y descanso' })).toHaveAttribute('href', '/ajustes/jornada');
  expect(await violations(page)).toEqual([]);
  expect(server.sent).toEqual([]);
});

test('an accountant, who cannot open that setting, reads who answers and gets no link', async ({ page }) => {
  const server = await open(page, [jose]);
  Object.assign(server.payroll, { needs_rest_answer: true });
  await page.reload();
  await expect(page.getByText('Falta decir si el sueldo por día ya incluye el descanso.')).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar periodo' }).filter({ visible: true }).click();
  await expect(page.getByRole('dialog', { name: 'Cerrar periodo' }).getByText('Lo contesta un Admin.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Jornada y descanso' })).toHaveCount(0);
});

test('a deduction that was taken away can be put back', async ({ page }) => {
  await open(page, [jose, miguel]);
  await page.getByRole('button', { name: 'Descontar $500.00 a Miguel Torres. Cambiar' }).click();
  const sheet = page.getByRole('dialog', { name: 'Descontar a Miguel Torres' });
  await sheet.getByLabel('Descontar de sus adelantos').fill('0');
  await sheet.getByRole('button', { name: 'Aplicar' }).click();
  await page.getByRole('button', { name: 'Descontar $0.00 a Miguel Torres. Cambiar' }).click();
  await sheet.getByLabel('Descontar de sus adelantos').fill('500');
  await sheet.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.getByRole('button', { name: 'Descontar $500.00 a Miguel Torres. Cambiar' })).toBeVisible();
});

test('less is taken when it was agreed, and it closes with the total that was seen', async ({ page }) => {
  const server = await open(page, [jose, miguel]);
  await page.getByRole('button', { name: 'Descontar $500.00 a Miguel Torres. Cambiar' }).click();
  const sheet = page.getByRole('dialog', { name: 'Descontar a Miguel Torres' });
  await sheet.getByLabel('Descontar de sus adelantos').fill('600');
  await sheet.getByRole('button', { name: 'Aplicar' }).click();
  await expect(sheet.getByText('Escribe un importe de $0.00 a $500.00.')).toBeVisible();
  await sheet.getByLabel('Descontar de sus adelantos').fill('100');
  await sheet.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.getByRole('region', { name: 'Total' }).getByText('$9,225.00')).toBeVisible();
  // A phone shows the total on the dark card.
  const isPhone = page.viewportSize()!.width < 1024;
  await expect(page.getByRole('region', { name: 'Total' })).toHaveClass(isPhone ? /cc-hero/ : /^cc-card$/);
  server.conflict = 'El total cambió. Revísalo antes de cerrar.';
  const close = async () => {
    await page.getByRole('button', { name: 'Cerrar periodo' }).filter({ visible: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cerrar periodo' }).click();
  };
  await close();
  expect(server.sent[0]!.body).toEqual({ version: 1, net_cents: 9_225_00, seen: 'lo que se vio', deductions: [{ employee_id: miguel.employee_id, amount_cents: 100_00 }] });
  expect(await violations(page)).toEqual([]);
  await page.getByRole('dialog').getByRole('button', { name: 'Revisar' }).click();
  await expect(page.getByText('El total cambió. Revísalo antes de cerrar.')).toBeVisible();
  await close();
  await expect(page.getByRole('heading', { name: 'Periodo cerrado' })).toBeVisible();
  await expect(page.getByText('Ya puedes pagar y recoger firmas.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Firmar recibos' })).toHaveAttribute('href', '/personal/nomina/recibo/r-José');
  await expect(page.getByRole('link', { name: 'Volver a Personal' })).toHaveAttribute('href', '/personal');
  expect(await violations(page)).toEqual([]);
  expect(server.sent[1]!.body).toEqual({ version: 1, net_cents: 8_825_00, seen: 'lo que se vio', deductions: [] });
  // Coming back later, the period says the same and still leads to the signatures.
  await page.reload();
  await expect(page.getByText('Periodo cerrado. Ya puedes pagar y recoger firmas.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Firmar recibos' })).toHaveAttribute('href', '/personal/nomina/recibo/r-José');
  await page.getByRole('button', { name: 'Cancelar periodo' }).click();
  await expect(page.getByText(/Sus días quedan libres/)).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar periodo' }).click();
  await expect(seen(page, 'Se había calculado')).toBeVisible();
  expect(server.sent[2]).toMatchObject({ path: `/api/payroll-periods/${period.id}/cancel`, body: { version: 2 } });
});

test('with a signature it is no longer cancelled', async ({ page }) => {
  const server = await open(page, [slip(1, 'José Martínez', { id: 'r1', signed_at: '2026-01-28T17:00:00Z' })]);
  server.payroll.status = 'closed';
  await page.reload();
  await expect(page.getByText(/haz el ajuste en el siguiente periodo/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancelar periodo' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Firmar recibos' })).toHaveCount(0);
});

test('who cannot pay is not sent to sign, and each line of a phone opens its receipt', async ({ page, isMobile }) => {
  const server = await open(page, [slip(1, 'José Martínez', { id: 'r1' })], undefined, 'manager');
  server.payroll.status = 'closed';
  await page.reload();
  await expect(page.getByText(/Ya puedes pagar/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Firmar recibos' })).toHaveCount(0);
  if (isMobile) {
    await expect(page.getByRole('link', { name: /José Martínez/ })).toHaveAttribute('href', '/personal/nomina/recibo/r1');
    expect(await slack(page.getByRole('list', { name: 'Personas' }).locator('.cc-badge'))).toBeLessThan(30);
  }
});

test('the pay of who had a holiday says it', async ({ page, isMobile }) => {
  const off = slip(1, 'José Martínez', { pay: pay({ full_days: 5, half_days: 0, overtime_hours: '0' }), holidays: { unworked: '1', worked: '0' } });
  const half = slip(3, 'Ana Ruiz', { pay: pay({ full_days: 5, half_days: 0, overtime_hours: '0' }), holidays: { unworked: '0', worked: '0.5' } });
  const both = slip(2, 'Miguel Torres', { pay: pay({ full_days: 6, half_days: 0, overtime_hours: '0' }), holidays: { unworked: '0.5', worked: '2' } });
  await open(page, [off, both, half]);
  for (const text of isMobile ? ['5 días, 1 festivo', '5 días, medio día festivo trabajado', '6 días, 0.5 festivos, 2 festivos trabajados'] : ['Festivos', '1 festivo', 'Medio día festivo trabajado', '0.5 festivos, 2 festivos trabajados']) await expect(seen(page, text)).toBeVisible();
});
