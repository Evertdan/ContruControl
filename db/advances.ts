import { sql } from 'drizzle-orm';
import type { Page } from '@/lib/server/page';
import { isReached, type EmployeeReach } from './employees';
import type { Kind } from './records';
import type { Transaction } from './tenant';
import { expenses, type ExpenseFields } from './transactions';

export type AdvanceFields = {
  employee_id: string; given_on: string; amount_cents: number; notes: string | null;
  /** What went over what was earned when it was given. Nothing in one registered before the first rules, which is taken whole. */
  loan_cents: number | null;
};
export const advances: Kind<AdvanceFields> = {
  table: 'salary_advances',
  entityType: 'salary_advance',
  action: 'payroll.write',
  fields: ['employee_id', 'given_on', 'amount_cents', 'notes', 'loan_cents'],
  columns: sql`id, version, employee_id, given_on::text as given_on, amount_cents::float8 as amount_cents, notes, loan_cents::float8 as loan_cents`,
  messages: { missing: 'No encontramos este adelanto.', duplicate: 'Ese adelanto ya existe con otros datos.', changed: 'Alguien cambió este adelanto. Revisa los datos actuales.' },
};

/** Money that goes out because of another record. The unique source prevents paying it twice. */
export const payments: Kind<ExpenseFields & { source_type: string; source_id: string }> = {
  ...expenses, fields: [...expenses.fields, 'source_type', 'source_id'], columns: sql`${expenses.columns}, source_id`,
  messages: { ...expenses.messages, duplicate: 'Ese pago ya existe con otros datos.' },
};

/** An advance with the money that went out for it. */
export type Advance = AdvanceFields & {
  id: string; version: number; employee_name: string; recovered_cents: number; pending_cents: number; cancelled_at: string | null;
  transaction_id: string; folio: string; payment_method: string; cancel_reason: string | null; cancelled_by: string | null;
};
const isOpen = sql`a.cancelled_at is null and a.recovered_cents < a.amount_cents`;
const rowsOf = (tx: Transaction, reach: EmployeeReach, where: ReturnType<typeof sql>) => tx.execute<Advance>(sql`
  select a.id, a.version, a.employee_id, employees.name as employee_name, a.given_on::text as given_on, a.amount_cents::float8 as amount_cents, a.recovered_cents::float8 as recovered_cents, a.notes, a.loan_cents::float8 as loan_cents,
    (case when a.cancelled_at is null then a.amount_cents - a.recovered_cents else 0 end)::float8 as pending_cents, to_char(a.cancelled_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as cancelled_at,
    t.id as transaction_id, t.folio, t.payment_method, t.decision_reason as cancel_reason, t.decided_by as cancelled_by
  from salary_advances a join employees on employees.id = a.employee_id join transactions t on t.source_type = 'salary_advance' and t.source_id = a.id
  where ${isReached(reach)} and ${where}`);

export const findAdvance = async (tx: Transaction, id: string, reach: EmployeeReach): Promise<Advance | undefined> => (await rowsOf(tx, reach, sql`a.id = ${id}`)).rows[0];

export type AdvanceFilter = { employee_id?: string | undefined; state: 'open' | 'all' };
const matches = ({ employee_id, state }: AdvanceFilter) => sql`${state === 'open' ? isOpen : sql`true`} ${employee_id ? sql`and a.employee_id = ${employee_id}` : sql``}`;
/** The latest first. */
export async function listAdvances(tx: Transaction, { after, limit }: Page, filter: AdvanceFilter, reach: EmployeeReach): Promise<Advance[]> {
  return (await rowsOf(tx, reach, sql`${matches(filter)} ${after ? sql`and (a.given_on::text, a.id) < (${after[0]}, ${after[1]}::uuid)` : sql``} order by a.given_on desc, a.id desc limit ${limit + 1}`)).rows;
}

/** What the workers of this list still owe. */
export async function pendingAdvances(tx: Transaction, filter: AdvanceFilter, reach: EmployeeReach): Promise<number> {
  const { rows } = await tx.execute<{ total: number }>(sql`
    select coalesce(sum(a.amount_cents - a.recovered_cents), 0)::float8 as total from salary_advances a join employees on employees.id = a.employee_id where ${isReached(reach)} and ${matches({ ...filter, state: 'open' })}`);
  return rows[0]!.total;
}

export async function cancelAdvanceRow(tx: Transaction, id: string): Promise<void> {
  await tx.execute(sql`update salary_advances set cancelled_at = now() where id = ${id}`);
}
