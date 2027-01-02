import { sql } from 'drizzle-orm';
import type { Page } from '@/lib/server/page';
import type { Letterhead } from '@/lib/server/pdf';
import { letterhead } from './quotes';
import type { Kind } from './records';
import type { Transaction } from './tenant';

export type PeriodFields = { project_id: string | null; starts_on: string; ends_on: string };
export type PeriodStatus = 'draft' | 'closed' | 'paid' | 'cancelled';
export type Period = PeriodFields & { id: string; version: number; status: PeriodStatus; project_name: string | null; closed_at: string | null };
const periodFields = sql`p.id, p.version, p.project_id, p.starts_on::text as starts_on, p.ends_on::text as ends_on, p.status, to_char(p.closed_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as closed_at, (select name from projects where id = p.project_id) as project_name`;
export const periods: Kind<PeriodFields> = {
  table: 'payroll_periods',
  entityType: 'payroll_period',
  action: 'payroll.write',
  fields: ['project_id', 'starts_on', 'ends_on'],
  columns: sql`id, version, project_id, starts_on::text as starts_on, ends_on::text as ends_on`,
  messages: { missing: 'No encontramos esta prenómina.', duplicate: 'Esa prenómina ya existe con otros datos.', changed: 'Alguien cambió esta prenómina. Revisa los datos actuales.' },
};

export async function findPeriod(tx: Transaction, id: string, lock = false): Promise<Period | undefined> {
  const { rows } = await tx.execute<Period>(sql`select ${periodFields} from payroll_periods p where p.id = ${id} ${lock ? sql`for update of p` : sql``}`);
  return rows[0];
}

/** `projectIds` leaves out the periods of the whole company and of other projects. */
export type PeriodFilter = { projectIds?: string[] | undefined; project_id?: string | undefined; status?: PeriodStatus | undefined };
/** The latest first. A draft has no total yet: its days can still change. */
export async function listPeriods(tx: Transaction, { after, limit }: Page, { projectIds, project_id, status }: PeriodFilter): Promise<(Period & { people: number | null; net_cents: number | null })[]> {
  const { rows } = await tx.execute<Period & { people: number | null; net_cents: number | null }>(sql`
    select ${periodFields}, case when p.status in ('closed', 'paid') then t.people end as people, case when p.status in ('closed', 'paid') then t.net end as net_cents
    from payroll_periods p, lateral (select count(*)::int as people, coalesce(sum(net_cents), 0)::float8 as net from payroll_items where period_id = p.id) t
    where true ${projectIds ? sql`and p.project_id = any(${sql.param(projectIds)}::uuid[])` : sql``} ${project_id ? sql`and p.project_id = ${project_id}` : sql``} ${status ? sql`and p.status = ${status}` : sql``}
      ${after ? sql`and (p.ends_on::text, p.id) < (${after[0]}, ${after[1]}::uuid)` : sql``}
    order by p.ends_on desc, p.id desc limit ${limit + 1}`);
  return rows;
}

export type Unpaid = {
  id: string; employee_id: string; date: string; name: string; category: string; project_id: string; budget_category_id: string | null;
  day_fraction: '0' | '0.5' | '1'; overtime_hours: string; daily_wage_cents: number; overtime_rate_cents: number; is_holiday: boolean; /** As the worker has it, or else the company. */ includes_rest: boolean | null; zone: 'general' | 'border'; trade: string | null;
};
const worked = sql`a.id, a.employee_id, a.work_date::text as date, a.project_id, a.budget_category_id, trim_scale(a.day_fraction)::text as day_fraction, trim_scale(a.overtime_hours)::text as overtime_hours,
  a.daily_wage_cents::float8 as daily_wage_cents, a.overtime_rate_cents::float8 as overtime_rate_cents, a.is_holiday`;
type Scope = { projectId?: string | undefined; projectIds?: string[] | undefined; employeeId?: string | undefined; from?: string | undefined; to?: string | undefined };
/** The days in lists that no period has paid. */
export async function unpaidDays(tx: Transaction, { projectId, projectIds, employeeId, from, to }: Scope): Promise<Unpaid[]> {
  const { rows } = await tx.execute<Unpaid>(sql`
    select ${worked}, e.name, e.category, coalesce(e.wage_includes_rest, o.wage_includes_rest) as includes_rest, o.wage_zone as zone, e.trade
    from attendance a join employees e on e.id = a.employee_id join organizations o on o.id = a.organization_id
    where a.payroll_item_id is null ${projectIds ? sql`and a.project_id = any(${sql.param(projectIds)}::uuid[])` : sql``} ${projectId ? sql`and a.project_id = ${projectId}` : sql``} ${employeeId ? sql`and a.employee_id = ${employeeId}` : sql``} ${from ? sql`and a.work_date >= ${from}` : sql``} ${to ? sql`and a.work_date <= ${to}` : sql``}
    order by lower(e.name), e.id, a.work_date, a.created_at, a.id`);
  return rows;
}

export type WeekDay = Omit<Unpaid, 'name' | 'category' | 'includes_rest' | 'zone' | 'trade'> & { is_paid: boolean; /** What its extra hours and its worked holiday got by law, or null if no receipt says it. */ paid_overtime_cents: number | null; /** What it got as a day. */ paid_day_cents: number | null };
/** Every day of these weeks, by date, whoever paid it. Those of one date come in the order in which they were paid, and then in the one in which their lists were saved. */
export async function weekDays(tx: Transaction, weeks: { employee_id: string; monday: string }[]): Promise<WeekDay[]> {
  if (weeks.length === 0) return [];
  const { rows } = await tx.execute<WeekDay>(sql`
    select ${worked}, a.payroll_item_id is not null as is_paid, paid.cents::float8 as paid_overtime_cents, paid.day_cents::float8 as paid_day_cents
    from unnest(${sql.param(weeks.map((one) => one.employee_id))}::uuid[], ${sql.param(weeks.map((one) => one.monday))}::date[]) w(employee_id, monday)
    join attendance a on a.employee_id = w.employee_id and a.work_date between w.monday and w.monday + 6
    cross join lateral (
      select sum(d.holiday_cents + d.double_cents + d.triple_cents + d.difference_cents) as cents, sum(d.day_cents) as day_cents, min(d.created_at) as since
      from payroll_item_days d join payroll_items i on i.id = d.payroll_item_id join payroll_periods p on p.id = i.period_id where d.attendance_id = a.id and p.status <> 'cancelled') paid
    order by a.work_date, paid.since nulls first, a.created_at, a.id`);
  return rows;
}

export type OpenAdvance = { id: string; employee_id: string; given_on: string; pending_cents: number; /** Nothing in one registered before the first rules. */ loan_cents: number | null };
/** What these workers still owe, from the oldest advance. What was saved as a loan is the last part of each one. */
export async function openAdvances(tx: Transaction, ids: string[]): Promise<OpenAdvance[]> {
  if (ids.length === 0) return [];
  const { rows } = await tx.execute<OpenAdvance>(sql`
    select id, employee_id, given_on::text as given_on, (amount_cents - recovered_cents)::float8 as pending_cents, (case when loan_cents is not null then least(loan_cents, amount_cents - recovered_cents) end)::float8 as loan_cents from salary_advances
    where employee_id = any(${sql.param(ids)}::uuid[]) and cancelled_at is null and recovered_cents < amount_cents order by given_on, created_at, id`);
  return rows;
}

type Owner = { organizationId: string; userId: string };
/**
 * Nobody takes lists, gives advances or closes another period meanwhile. Always the projects first and then the
 * workers, like a list does, so they wait for each other instead of blocking.
 */
export async function lockPayroll(tx: Transaction): Promise<void> {
  await tx.execute(sql`select 1 from projects order by id for share`);
  await tx.execute(sql`select 1 from employees order by id for update`);
}

export type Slip = { full_days: number; half_days: number; overtime_hours: string; gross_cents: number; deductions_cents: number; net_cents: number };
type Closing = { periodId: string; endsOn: string; employeeId: string; pay: Slip; days: string[]; charges: { project_id: string; budget_category_id: string | null; amount_cents: number }[]; deductions: { id: string; amount_cents: number }[] };
/** Freezes what a worker is paid: takes the days, discounts the advances and charges the projects. Answers the id of the receipt. */
export async function addSlip(tx: Transaction, { organizationId, userId }: Owner, { periodId, endsOn, employeeId, pay, days, charges, deductions }: Closing): Promise<string> {
  const id = crypto.randomUUID();
  await tx.execute(sql`
    insert into payroll_items (id, organization_id, created_by, period_id, employee_id, full_days, half_days, overtime_hours, gross_cents, deductions_cents, net_cents)
    values (${id}, ${organizationId}, ${userId}, ${periodId}, ${employeeId}, ${pay.full_days}, ${pay.half_days}, ${pay.overtime_hours}::numeric, ${pay.gross_cents}, ${pay.deductions_cents}, ${pay.net_cents})`);
  const taken = await tx.execute(sql`update attendance set payroll_item_id = ${id} where id = any(${sql.param(days)}::uuid[]) and payroll_item_id is null`);
  if (taken.rowCount !== days.length) throw new Error('A day of this period was already paid.');
  for (const one of deductions) {
    await tx.execute(sql`insert into salary_advance_deductions (id, organization_id, created_by, advance_id, payroll_item_id, amount_cents) values (${crypto.randomUUID()}, ${organizationId}, ${userId}, ${one.id}, ${id}, ${one.amount_cents})`);
    await tx.execute(sql`update salary_advances set recovered_cents = recovered_cents + ${one.amount_cents} where id = ${one.id}`);
  }
  for (const one of charges) await tx.execute(sql`
    insert into cost_entries (id, organization_id, created_by, project_id, budget_category_id, category, occurred_on, amount_cents, source_type, source_id)
    values (${crypto.randomUUID()}, ${organizationId}, ${userId}, ${one.project_id}, ${one.budget_category_id}, 'labor', ${endsOn}, ${one.amount_cents}, 'payroll_item', ${id})`);
  return id;
}

/** From the lines of the receipt: how many were not worked and how many were. */
type Holidays = { unworked: string; worked: string };
export type SavedSlip = { holidays?: Holidays; /** The Sundays that were worked, since the first rules. */ sundays?: string[]; id: string; employee_id: string; name: string; category: string; signed_at: string | null; paid_at: string | null; pay: Slip };
export async function readSlips(tx: Transaction, periodId: string): Promise<SavedSlip[]> {
  const utc = (column: string) => sql`to_char(${sql.identifier(column)} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as ${sql.identifier(column)}`;
  const { rows } = await tx.execute<Omit<SavedSlip, 'holidays' | 'sundays'> & { holidays: Holidays | null; sundays: string[] | null }>(sql`
    select i.id, i.employee_id, e.name, e.category, ${utc('signed_at')}, ${utc('paid_at')}, json_build_object('full_days', i.full_days, 'half_days', i.half_days, 'overtime_hours', trim_scale(i.overtime_hours)::text,
      'gross_cents', i.gross_cents, 'deductions_cents', i.deductions_cents, 'net_cents', i.net_cents) as pay,
      (select json_build_object('unworked', trim_scale(coalesce(sum(quantity) filter (where kind = 'holiday'), 0))::text, 'worked', trim_scale(coalesce(sum(quantity) filter (where kind = 'holiday_worked'), 0))::text)
        from payroll_item_lines where payroll_item_id = i.id and kind in ('holiday', 'holiday_worked') having count(*) > 0) as holidays,
      (select json_agg(distinct work_date::text) from attendance where payroll_item_id = i.id and day_fraction > 0 and extract(isodow from work_date) = 7 and work_date >= (select min(starts_on) from labor_rules)) as sundays
    from payroll_items i join employees e on e.id = i.employee_id where i.period_id = ${periodId} order by lower(e.name), e.id`);
  return rows.map(({ holidays, sundays, ...slip }) => ({ ...slip, ...(holidays && { holidays }), ...(sundays && { sundays }) }));
}

export async function setPeriodStatus(tx: Transaction, id: string, status: PeriodStatus): Promise<void> {
  await tx.execute(sql`update payroll_periods set status = ${status}, closed_at = case when ${status} = 'closed' then now() else closed_at end where id = ${id}`);
}

const inPeriod = (id: string) => sql`(select id from payroll_items where period_id = ${id})`;
/** The phones download again the days of a period, to know if they can still be corrected. */
export async function publishDays(tx: Transaction, periodId: string): Promise<void> {
  await tx.execute(sql`
    insert into change_log (organization_id, project_id, entity_type, entity_id, operation)
    select organization_id, project_id, 'attendance', id, 'upsert' from attendance where payroll_item_id in ${inPeriod(periodId)} order by id`);
}

/** Whether another period, still valid, paid something that was missing in days of this one. */
export async function isCorrected(tx: Transaction, id: string): Promise<boolean> {
  const { rows } = await tx.execute(sql`
    select 1 from attendance a join payroll_item_days d on d.attendance_id = a.id join payroll_items i on i.id = d.payroll_item_id join payroll_periods p on p.id = i.period_id
    where a.payroll_item_id in ${inPeriod(id)} and d.day_cents + d.difference_cents > 0 and p.id <> ${id} and p.status <> 'cancelled' limit 1`);
  return rows.length > 0;
}

/** Gives back everything that closing took. The slips stay as history, and a reversal compensates each charge. */
export async function releasePeriod(tx: Transaction, { organizationId, userId }: Owner, id: string): Promise<void> {
  await tx.execute(sql`
    update salary_advances a set recovered_cents = a.recovered_cents - d.total
    from (select advance_id, sum(amount_cents) as total from salary_advance_deductions where payroll_item_id in ${inPeriod(id)} group by advance_id) d where d.advance_id = a.id`);
  await tx.execute(sql`
    insert into cost_entries (id, organization_id, created_by, project_id, budget_category_id, category, occurred_on, amount_cents, source_type, source_id)
    select gen_random_uuid(), ${organizationId}, ${userId}, project_id, budget_category_id, category, occurred_on, -amount_cents, 'reversal', source_id
    from cost_entries where source_type = 'payroll_item' and source_id in ${inPeriod(id)}`);
  await tx.execute(sql`update attendance set payroll_item_id = null where payroll_item_id in ${inPeriod(id)}`);
}

/** A receipt with the days that it pays. `signature_file_id` is what the worker drew. */
export type SavedReceipt = Omit<SavedSlip, 'pay'> & Slip & { period_id: string; version: number; signature_file_id: string | null; /** The money that went out. One of $0 has none. */ payment: { folio: string; payment_method: string } | null };
export async function findReceipt(tx: Transaction, id: string): Promise<SavedReceipt | undefined> {
  const { rows } = await tx.execute<Pick<SavedReceipt, 'period_id' | 'version' | 'signature_file_id' | 'payment'>>(sql`
    select period_id, version, signature_file_id, (select json_build_object('folio', folio, 'payment_method', payment_method) from transactions where source_type = 'payroll' and source_id = i.id) as payment from payroll_items i where id = ${id}`);
  const slip = rows[0] && (await readSlips(tx, rows[0].period_id)).find((one) => one.id === id);
  if (!slip) return undefined;
  const { pay, ...rest } = slip;
  return { ...rest, ...pay, ...rows[0]! };
}

/** Answers whether all the receipts of the period are paid. */
export async function payReceipt(tx: Transaction, { id, period_id }: { id: string; period_id: string }): Promise<boolean> {
  await tx.execute(sql`update payroll_items set paid_at = now() where id = ${id}`);
  return (await tx.execute(sql`select 1 from payroll_items where period_id = ${period_id} and paid_at is null and gross_cents > 0 limit 1`)).rows.length === 0;
}

export type ReceiptDay = { date: string; project_name: string; day_fraction: '0' | '0.5' | '1'; overtime_hours: string; daily_wage_cents: number; overtime_rate_cents: number; is_holiday?: boolean };
export async function receiptDays(tx: Transaction, id: string): Promise<ReceiptDay[]> {
  const { rows } = await tx.execute<Omit<ReceiptDay, 'is_holiday'> & { is_holiday: boolean }>(sql`
    select a.work_date::text as date, p.name as project_name, trim_scale(a.day_fraction)::text as day_fraction, trim_scale(a.overtime_hours)::text as overtime_hours, a.daily_wage_cents::float8 as daily_wage_cents, a.overtime_rate_cents::float8 as overtime_rate_cents, a.is_holiday
    from attendance a join projects p on p.id = a.project_id where a.payroll_item_id = ${id} order by a.work_date, p.name, a.id`);
  // Only when it is one: with it in the others, every PDF would be drawn again.
  return rows.map(({ is_holiday, ...day }) => ({ ...day, ...(is_holiday && { is_holiday }) }));
}

export type SavedLine = { kind: 'full' | 'half' | 'overtime' | 'holiday' | 'holiday_worked' | 'rest' | 'overtime_double' | 'overtime_triple' | 'overtime_difference'; quantity: string; rate_cents: number; amount_cents: number; date?: string; is_other_project?: true };
/** Keeps the lines of a receipt for good, in this order. */
export async function addLines(tx: Transaction, { organizationId, userId }: Owner, { id, gross_cents }: { id: string; gross_cents: number }, lines: SavedLine[]): Promise<void> {
  if (lines.reduce((total, one) => total + one.amount_cents, 0) !== gross_cents) throw new Error('The lines of a receipt do not add up to what was earned.');
  if (lines.length === 0) return;
  await tx.execute(sql`
    insert into payroll_item_lines (id, organization_id, created_by, payroll_item_id, position, kind, quantity, rate_cents, amount_cents, work_date, is_other_project)
    values ${sql.join(lines.map((one, index) => sql`(${crypto.randomUUID()}, ${organizationId}, ${userId}, ${id}, ${index + 1}, ${one.kind}, ${one.quantity}::numeric, ${one.rate_cents}, ${one.amount_cents}, ${one.date ?? null}, ${one.is_other_project ?? false})`), sql`, `)}`);
}

type PaidDay = { id: string; day_cents: number; rest_cents: number; holiday: { worked: { amount_cents: number } }; double: { amount_cents: number }; triple: { amount_cents: number }; difference_cents: number };
/** Keeps what a receipt paid for each day by law. */
export async function addPaidDays(tx: Transaction, { organizationId, userId }: Owner, id: string, days: PaidDay[]): Promise<void> {
  if (days.length === 0) return;
  // The time of the clock and not of the transaction: one that began before could have waited for another to close.
  await tx.execute(sql`
    with clock as materialized (select clock_timestamp() as now)
    insert into payroll_item_days (id, organization_id, created_by, created_at, payroll_item_id, attendance_id, day_cents, rest_cents, holiday_cents, double_cents, triple_cents, difference_cents)
    values ${sql.join(days.map((one) => sql`(${crypto.randomUUID()}, ${organizationId}, ${userId}, (select now from clock), ${id}, ${one.id}, ${one.day_cents}, ${one.rest_cents}, ${one.holiday.worked.amount_cents}, ${one.double.amount_cents}, ${one.triple.amount_cents}, ${one.difference_cents})`), sql`, `)}`);
}

/** None for a receipt closed before they were kept, or with only absences. */
export async function savedLines(tx: Transaction, id: string): Promise<SavedLine[]> {
  const { rows } = await tx.execute<Omit<SavedLine, 'date' | 'is_other_project'> & { date: string | null; is_other_project: boolean }>(sql`
    select kind, trim_scale(quantity)::text as quantity, rate_cents::float8 as rate_cents, amount_cents::float8 as amount_cents, work_date::text as date, is_other_project from payroll_item_lines where payroll_item_id = ${id} order by position`);
  // Only the lines of a difference have the last two: with them in the others, every PDF would be drawn again.
  return rows.map(({ date, is_other_project, ...line }) => ({ ...line, ...(date && { date }), ...(is_other_project && { is_other_project }) }));
}

export async function signReceipt(tx: Transaction, id: string, fileId: string): Promise<void> {
  await tx.execute(sql`update payroll_items set signature_file_id = ${fileId}, signed_at = now() where id = ${id}`);
}

export type PrintedReceipt = Pick<Slip, 'gross_cents' | 'deductions_cents' | 'net_cents'> & { name: string; category: string; starts_on: string; ends_on: string; project_name: string | null; signed_on: string | null; paid_on: string | null; is_cancelled: boolean; signature_key: string | null; company: Letterhead };
/** What the paper says, with the days at the company. */
export async function findPrintedReceipt(tx: Transaction, id: string): Promise<PrintedReceipt | undefined> {
  const { rows } = await tx.execute<PrintedReceipt>(sql`
    select e.name, e.category, r.starts_on::text as starts_on, r.ends_on::text as ends_on, (select name from projects where id = r.project_id) as project_name, i.gross_cents::float8 as gross_cents, i.deductions_cents::float8 as deductions_cents, i.net_cents::float8 as net_cents,
      (i.signed_at at time zone o.timezone)::date::text as signed_on, (i.paid_at at time zone o.timezone)::date::text as paid_on, r.status = 'cancelled' as is_cancelled, (select storage_key from files where id = i.signature_file_id) as signature_key, ${letterhead} as company
    from payroll_items i join employees e on e.id = i.employee_id join payroll_periods r on r.id = i.period_id join organizations o on o.id = i.organization_id where i.id = ${id}`);
  return rows[0];
}

export type WorkerPayslip = { id: string; starts_on: string; ends_on: string; net_cents: number; paid_on: string | null; is_signed: boolean };
/** The latest period first, without the cancelled ones. `projectIds` leaves out the periods of the whole company and of other projects. */
export async function listPayslips(tx: Transaction, { after, limit }: Page, employeeId: string, projectIds?: string[]): Promise<WorkerPayslip[]> {
  const { rows } = await tx.execute<WorkerPayslip>(sql`
    select i.id, p.starts_on::text as starts_on, p.ends_on::text as ends_on, i.net_cents::float8 as net_cents, (i.paid_at at time zone o.timezone)::date::text as paid_on, i.signed_at is not null as is_signed
    from payroll_items i join payroll_periods p on p.id = i.period_id join organizations o on o.id = i.organization_id
    where i.employee_id = ${employeeId} and p.status <> 'cancelled' ${projectIds ? sql`and p.project_id = any(${sql.param(projectIds)}::uuid[])` : sql``}
      ${after ? sql`and (p.ends_on::text, i.id) < (${after[0]}, ${after[1]}::uuid)` : sql``}
    order by p.ends_on desc, i.id desc limit ${limit + 1}`);
  return rows;
}
