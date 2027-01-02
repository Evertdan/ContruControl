import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { addDays, todayIn } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import { addProject, api, expectFacts, expectText, joinCompany, openCompany, row, saved, seen, sign } from './company';

const [jose, miguel] = ['José Martínez', 'Miguel Torres'];
// The three days before today, whatever day it is. A list is only demanded from the day when the worker was
// assigned, which is today, so no Monday to Saturday is missing here, and a list of a Sunday is accepted.
const today = todayIn('America/Mexico_City', new Date());
const [first, second, third] = [addDays(today, -3), addDays(today, -2), addDays(today, -1)] as const;

// From 2027 the extra hours are paid at double: 433.35 / 8 × 2 × 2.5 = 270.84. Before, at the captured rate: 168.63.
const byLaw = first >= '2027-01-01';
const extra = byLaw ? 270_84 : 168_63;
const more = extra - 168_63; // what José gets over the amounts written below
const pesos = (cents: number) => formatMxn(BigInt(cents));

async function openDay(page: Page, date: string) {
  await page.goto('/personal/lista');
  await page.getByLabel('Fecha').fill(date);
  await expect(page.getByRole('list', { name: 'Personal de la obra' }).locator('> li')).toHaveCount(2);
}
const dayOf = (page: Page, name: string) => page.getByRole('group', { name });
const mark = (page: Page, name: string, day: string) => dayOf(page, name).getByRole('button', { name: day, exact: true }).click();
async function saveDay(page: Page, present: string) {
  await expect(page.getByText(present)).toBeVisible();
  await seen(page, 'button', 'Guardar lista').click();
  await expect(page.getByText('Lista guardada')).toBeVisible();
}

/** What the period pays: to each person, and in all. */
async function expectPayroll(page: Page, total: string, people: Record<string, string>) {
  await expect(page.getByRole('region', { name: 'Total' })).toContainText(total);
  for (const [name, net] of Object.entries(people)) await expect(row(page, name)).toContainText(net);
}

async function signAndPay(page: Page, method: string) {
  await sign(page, 'Área de firma');
  await page.getByRole('radio', { name: method }).check();
  await page.getByRole('button', { name: 'Pagar y guardar firma' }).click();
  await expect(page.getByText(new RegExp(`^Pagado, hoy .*, por ${method.toLowerCase()}\\. Salida `))).toBeVisible();
}

test('attendance, payroll with an advance, signatures and payment', async ({ page, browser }) => {
  const company = await openCompany(page, 'Roberto López', 'Constructora Recorrido');
  const concepts = [{ name: 'Muros', unit: 'm2', quantity: '100', unit_cost_cents: 700_55, unit_price_cents: 1_000_00 }];
  const project = await addProject(page, 'Familia Nieto', { name: 'Casa Nieto', contract_cents: 100_000_00, advance_rate: '0' }, concepts);
  const worker = { category: 'Albañil', project_ids: [project] };
  const joseId = randomUUID();
  await api(page, 'POST', '/api/employees', { id: joseId, name: jose, daily_wage_cents: 433_35, pays_overtime: true, overtime_rate_cents: 67_45, ...worker });
  await api(page, 'POST', '/api/employees', { id: randomUUID(), name: miguel, daily_wage_cents: 387_25, ...worker });
  // Without this answer, no period with days of 2027 closes.
  const { limit: _limit, next_limit: _next, ...week } = await api<Record<string, unknown>>(page, 'GET', '/api/settings/work-week');
  await api(page, 'PATCH', '/api/settings/work-week', { ...week, wage_includes_rest: true });
  const resident = await joinCompany(page, browser, 'Luis Hernández', 'resident', [project]);

  // The resident takes the three lists.
  await openDay(resident, first);
  await resident.getByRole('button', { name: 'Todos completos' }).click();
  const line = row(resident, jose);
  await line.getByText('Horas extra y partida').click();
  await line.getByLabel('Horas extra').fill('2.5');
  await line.getByLabel('Partida (opcional)').selectOption('Obra negra');
  await saveDay(resident, '2 de 2 presentes');
  await openDay(resident, second);
  await mark(resident, jose, 'Medio');
  await mark(resident, miguel, 'Falta');
  await saveDay(resident, '1 de 2 presentes');
  await openDay(resident, third);
  await mark(resident, jose, 'Completo');
  await mark(resident, miguel, 'Medio');
  await saveDay(resident, '2 de 2 presentes');
  // José already worked for it: from 2027, before those days it would be a loan and less could be taken.
  await api(page, 'POST', '/api/salary-advances', { id: randomUUID(), employee_id: joseId, amount_cents: 500_55, given_on: third, payment_method: 'cash' });

  // José: 2 × 433.35 + 216.68 + 2.5 × 67.45 (168.63) = 1,252.01, and `more` from 2027. Miguel: 387.25 + 193.63 = 580.88.
  await page.goto('/personal/nomina');
  await seen(page, 'button', 'Nueva prenómina').click();
  const period = page.getByRole('dialog', { name: 'Elegir periodo' });
  await period.getByLabel('Desde').fill(first);
  await period.getByLabel('Hasta').fill(third);
  await period.getByLabel('Obra').selectOption('Casa Nieto');
  await period.getByRole('button', { name: 'Calcular' }).click();
  await page.waitForURL(/\/nomina\/[\w-]{36}$/);
  const payroll = page.url();
  await expectPayroll(page, pesos(1_332_34 + more), { [jose]: pesos(751_46 + more), [miguel]: '$580.88' });

  // They agree to take only $300.25 of the $500.55 that José owes.
  await seen(page, 'button', `Descontar $500.55 a ${jose}. Cambiar`).click();
  const deduction = page.getByRole('dialog', { name: `Descontar a ${jose}` });
  await deduction.getByLabel('Descontar de sus adelantos').fill('300.25');
  await deduction.getByRole('button', { name: 'Aplicar' }).click();
  await expectPayroll(page, pesos(1_532_64 + more), { [jose]: pesos(951_76 + more), [miguel]: '$580.88' });
  await seen(page, 'button', 'Cerrar periodo').click();
  const closing = page.getByRole('dialog', { name: 'Cerrar periodo' });
  await expect(closing).toContainText(`Se pagarán ${pesos(1_532_64 + more)} a 2 personas.`);
  await closing.getByRole('button', { name: 'Cerrar periodo' }).click();
  await expectText(page, 'Periodo cerrado');

  // José signs and is paid in cash. Without a signature nothing goes out.
  await page.getByRole('link', { name: 'Firmar recibos' }).click();
  await page.waitForURL(/\/recibo\/[\w-]{36}$/);
  await expect(page.getByRole('heading', { level: 1, name: `Recibo de ${jose}` }).filter({ visible: true }).first()).toBeVisible();
  await expectFacts(page, 'Pago', { '2 días × $433.35': '$866.70', '1 medio día de $433.35': '$216.68', [byLaw ? '2.5 h extra al doble × $108.34' : '2.5 h extra × $67.45']: pesos(extra), Adelantos: '−$300.25', Recibe: pesos(951_76 + more) });
  await expect(page.getByText('Le quedan $200.30 de adelantos por descontar.')).toBeVisible();
  await page.getByRole('button', { name: 'Pagar y guardar firma' }).click();
  await expect(page.getByText(`Falta la firma de ${jose}.`)).toBeVisible();
  await signAndPay(page, 'Efectivo');

  // Then Miguel, by transfer.
  await page.goto(payroll);
  await expect(row(page, jose)).toContainText('Pagada');
  await expect(row(page, miguel)).toContainText('Por firmar');
  await row(page, miguel).getByRole('link').click();
  await page.waitForURL(/\/recibo\/[\w-]{36}$/);
  await expectFacts(page, 'Pago', { '1 día × $387.25': '$387.25', '1 medio día de $387.25': '$193.63', Adelantos: '$0.00', Recibe: '$580.88' });
  await signAndPay(page, 'Transferencia');
  await page.goto('/personal/nomina');
  for (const text of ['Casa Nieto', pesos(1_532_64 + more), 'Pagada']) await expect(row(page, 'Casa Nieto')).toContainText(text);

  // The project costs what was worked, and only what was paid went out: 70,055.00 − 1,832.89 = 68,222.11, less `more`.
  await page.goto(`/proyectos/${project}`);
  await expectFacts(page, /^Dinero/, { Ejercido: pesos(1_832_89 + more), Disponible: pesos(68_222_11 - more) });
  await expectFacts(page, 'Flujo de efectivo, con IVA', { Salió: pesos(1_532_64 + more) });

  // A paid day does not change, neither on the screen of the resident nor asking the server.
  await openDay(resident, second);
  for (const name of [jose, miguel]) {
    await expect(row(resident, name)).toContainText('Ya está en una nómina');
    for (const day of ['Completo', 'Medio', 'Falta']) await expect(dayOf(resident, name).getByRole('button', { name: day, exact: true })).toBeDisabled();
  }
  await expect(resident.getByRole('button', { name: 'Guardar lista' })).toHaveCount(0);
  const refused = await resident.request.put('/api/attendance', { data: { project_id: project, date: second, reason: 'Sí trabajó', entries: [{ employee_id: joseId, version: 1, day_fraction: '1' }] } });
  expect([refused.status(), (await refused.json()).error.code]).toEqual([409, 'ATTENDANCE_ALREADY_PAID']);

  // What stayed in the base, once and to the cent.
  expect(await saved(company, 'select a.work_date::text as day, e.name, a.day_fraction::float as fraction, a.overtime_hours::float as extra, i.employee_id = e.id as is_paid from attendance a join employees e on e.id = a.employee_id left join payroll_items i on i.id = a.payroll_item_id order by a.work_date, e.name')).toEqual([
    { day: first, name: jose, fraction: 1, extra: 2.5, is_paid: true }, { day: first, name: miguel, fraction: 1, extra: 0, is_paid: true },
    { day: second, name: jose, fraction: 0.5, extra: 0, is_paid: true }, { day: second, name: miguel, fraction: 0, extra: 0, is_paid: true },
    { day: third, name: jose, fraction: 1, extra: 0, is_paid: true }, { day: third, name: miguel, fraction: 0.5, extra: 0, is_paid: true },
  ]);
  expect(await saved(company, 'select p.status, e.name, i.gross_cents::int as gross, i.deductions_cents::int as deducted, i.net_cents::int as net, i.paid_at >= i.signed_at as is_paid, f.status as signature from payroll_items i join payroll_periods p on p.id = i.period_id join employees e on e.id = i.employee_id left join files f on f.id = i.signature_file_id order by e.name')).toEqual([
    { status: 'paid', name: jose, gross: 1_252_01 + more, deducted: 300_25, net: 951_76 + more, is_paid: true, signature: 'ready' },
    { status: 'paid', name: miguel, gross: 580_88, deducted: 0, net: 580_88, is_paid: true, signature: 'ready' },
  ]);
  // The advance went out before, and is no cost of the project.
  expect(await saved(company, 'select t.source_type as source, t.type, t.category, t.status, t.project_id, t.payment_method as method, t.total_cents::int as total, e.name from transactions t left join payroll_items i on i.id = t.source_id left join employees e on e.id = i.employee_id order by t.folio')).toEqual([
    { source: 'salary_advance', project_id: null, method: 'cash', total: 500_55, name: null },
    { source: 'payroll', project_id: project, method: 'cash', total: 951_76 + more, name: jose },
    { source: 'payroll', project_id: project, method: 'transfer', total: 580_88, name: miguel },
  ].map((one) => ({ type: 'expense', category: 'labor', status: 'approved', ...one })));
  expect(await saved(company, 'select e.name, b.name as line, c.source_type as source, c.project_id, c.amount_cents::int as amount from cost_entries c left join payroll_items i on i.id = c.source_id left join employees e on e.id = i.employee_id left join budget_categories b on b.id = c.budget_category_id order by e.name, c.amount_cents')).toEqual([
    ...[{ name: jose, line: 'Obra negra', amount: 601_98 + more }, { name: jose, line: null, amount: 650_03 }].sort((a, b) => a.amount - b.amount), { name: miguel, line: null, amount: 580_88 },
  ].map((one) => ({ source: 'payroll_item', project_id: project, ...one })));
  expect(await saved(company, 'select amount_cents::int as amount, recovered_cents::int as recovered from salary_advances')).toEqual([{ amount: 500_55, recovered: 300_25 }]);
});
