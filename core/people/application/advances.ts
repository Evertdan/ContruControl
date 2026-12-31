import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { formatMxn } from '@/core/shared/money';
import { authorize, permissions } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { advances, cancelAdvanceRow, findAdvance, listAdvances, payments, pendingAdvances, type Advance } from '@/db/advances';
import { database, type Database } from '@/db/client';
import { employees, type Employee, type EmployeeReach } from '@/db/employees';
import { nextFolio } from '@/db/folios';
import { readLaborRules } from '@/db/labor';
import { openAdvances } from '@/db/payroll';
import { createRecord, findRecord, findRecords } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { cancelExpense, companyDays } from '@/db/transactions';
import { optional, readFields, text } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';
import { rulesOn } from '../domain/labor';
import { type LaborAdvance, loanRoom, splitAdvance } from '../domain/labor-advance';
import { earnedUntil, needsRestAnswer, payOf } from '../domain/payroll';
import { owedDays } from './payroll';

const invalid = 'Revisa los datos del adelanto.';
const uuid = z.uuid().toLowerCase();
const newAdvance = z.strictObject({
  id: uuid,
  employee_id: z.uuid('Elige a un trabajador.').toLowerCase(),
  amount_cents: z.int('Escribe cuánto le diste.').positive('Escribe un monto mayor a cero.').max(100_000_000_00, 'Revisa el monto: es demasiado grande.'),
  given_on: z.iso.date('Elige la fecha.').refine((day) => day >= '2000-01-01', 'Revisa la fecha.'),
  payment_method: z.enum(['cash', 'transfer'], 'Elige cómo se lo diste.'),
  notes: optional(text(500)).default(null),
});
const cancellation = z.strictObject({ version: z.int().positive(), reason: text(500).min(3, 'Escribe el motivo, de al menos 3 letras.') });
const filters = z.object({ employee_id: uuid.optional(), state: z.enum(['open', 'all']).default('all'), given_on: z.iso.date().optional() });

/** A manager sees only the advances of who works in their projects. */
function reachOf(person: AuthContext): EmployeeReach {
  return authorize(person, 'payroll.read') === 'organization' ? { assignedOnly: false } : { assignedOnly: true, projectIds: person.projectIds };
}
async function read(tx: Transaction, person: AuthContext, id: string): Promise<Advance> {
  const found = z.uuid().safeParse(id).success ? await findAdvance(tx, id, reachOf(person)) : undefined;
  if (!found) throw new AppError('NOT_FOUND', advances.messages.missing);
  return found;
}

const loansOf = (owed: LaborAdvance[]) => owed.reduce((all, one) => all + one.loan_cents, 0);
const onAccountOf = (owed: LaborAdvance[]) => owed.reduce((all, one) => all + one.on_account_cents, 0);
type Room = { on_account_room_cents: number; loan_room_cents: number };
/**
 * How much of an advance given that day would be on account, for what was earned until then and nobody has paid, and how much
 * more could be lent. Nothing when it is registered before the first rules, whatever its date. The days that back other
 * advances do not back this one, and what no day backs any more counts as lent.
 */
async function roomOf(tx: Transaction, { id, daily_wage_cents }: Pick<Employee, 'id' | 'daily_wage_cents'>, given_on: string, today: string): Promise<Room | undefined> {
  if (!rulesOn(await readLaborRules(tx), today)) return undefined;
  const [unpaid] = (await owedDays(tx, { employeeId: id })).values();
  const { by_law, owed } = payOf(unpaid?.days ?? [], await openAdvances(tx, [id]), undefined, unpaid?.weeks);
  const earned = unpaid ? earnedUntil(unpaid.days, by_law, unpaid.weeks, given_on) : 0;
  return { on_account_room_cents: Math.max(0, earned - onAccountOf(owed)), loan_room_cents: loanRoom(daily_wage_cents, loansOf(owed)) };
}
/** The part that is a loan, if it fits in what can be lent. */
function loanOf(amount_cents: number, { on_account_room_cents, loan_room_cents }: Room): number {
  const { loan_cents } = splitAdvance(amount_cents, on_account_room_cents, 0);
  if (loan_cents <= loan_room_cents) return loan_cents;
  const most = on_account_room_cents + loan_room_cents;
  throw new AppError('VALIDATION_FAILED', invalid, {
    amount_cents: most > 0 ? `Sus préstamos no pueden pasar de un mes de sueldo. Puedes darle hasta ${formatMxn(BigInt(most))}.` : 'Ya debe un mes de sueldo en préstamos y no tiene más días sin pagar. Por ahora no puedes darle otro adelanto.',
  });
}

/** Gives money to a worker, who owes it until their pay returns it. It goes out once, and it is no cost of a project: the days worked are. */
export async function createAdvance(person: AuthContext, input: unknown, db: Database = database()): Promise<{ record: Advance; created: boolean }> {
  authorize(person, 'payroll.write');
  const { id, payment_method, ...fields } = readFields(newAdvance, input, invalid);
  const wrong = (field: string, message: string) => new AppError('VALIDATION_FAILED', invalid, { [field]: message });
  const { organizationId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    // One at a time for each worker, also with their pay.
    const worker = (await findRecord(tx, employees, fields.employee_id, true)) as unknown as Employee;
    const { name, status, terminated_on } = worker;
    const { today } = await companyDays(tx, organizationId, null);
    // Sent again, it keeps the split of the first time.
    const [saved] = await findRecords(tx, advances, [id]);
    if (saved && saved.amount_cents !== fields.amount_cents) throw new AppError('IDEMPOTENCY_CONFLICT', advances.messages.duplicate);
    if (!saved && fields.given_on > today) throw wrong('given_on', 'La fecha no puede ser futura.');
    if (!saved && status === 'terminated' && fields.given_on > terminated_on!) throw wrong('employee_id', `${name} ya no trabaja en la empresa. No habría pago del cual descontarlo.`);
    const room = saved ? undefined : await roomOf(tx, worker, fields.given_on, today);
    const loan_cents = saved ? saved.loan_cents : room ? loanOf(fields.amount_cents, room) : null;
    const { created } = await createRecord(tx, advances, person, id, { ...fields, loan_cents }, `Registró un adelanto a ${name}.`);
    if (!created) {
      const record = await read(tx, person, id);
      if (record.payment_method !== payment_method) throw new AppError('IDEMPOTENCY_CONFLICT', advances.messages.duplicate);
      return { record, created };
    }
    const folio = await nextFolio(tx, organizationId, 'transaction', today);
    await createRecord(tx, payments, person, crypto.randomUUID(), {
      type: 'expense', folio, project_id: null, budget_category_id: null, category: 'labor', description: `Adelanto a ${name}`, occurred_on: fields.given_on, subtotal_cents: fields.amount_cents, tax_cents: 0, total_cents: fields.amount_cents,
      payment_method, has_invoice: false, status: 'approved', required_approver: null, decision_reason: null, decided_by: null, source_type: 'salary_advance', source_id: id,
    }, `Registró la salida ${folio}: adelanto a ${name}.`);
    return { record: await read(tx, person, id), created };
  });
}

export async function getAdvance(person: AuthContext, id: string, db: Database = database()): Promise<Advance> {
  authorize(person, 'payroll.read');
  return withOrganization(db, person.organizationId, (tx) => read(tx, person, id));
}

/**
 * What the days that nobody has paid are worth, the same as in a payroll. With `needs_rest_answer`, the rest could still be missing.
 * `loan_cents` is what they owe that none of their days backs, also the days out of reach. `deduct_cents` is what paying the days
 * in reach would take, when it is not all that fits.
 */
async function earnedBy(tx: Transaction, employeeId: string, reach: EmployeeReach, pending_cents: number): Promise<{ earned_cents: number; needs_rest_answer?: true; loan_cents?: number; deduct_cents?: number }> {
  const [unpaid] = (await owedDays(tx, { employeeId, projectIds: reach.assignedOnly ? reach.projectIds : undefined })).values();
  // Nothing pending also means a worker out of reach.
  const open = pending_cents > 0 ? await openAdvances(tx, [employeeId]) : [];
  const { pay, owed } = payOf(unpaid?.days ?? [], open, undefined, unpaid?.weeks);
  const [all] = reach.assignedOnly && open.length > 0 ? (await owedDays(tx, { employeeId })).values() : [];
  const loan_cents = loansOf(all ? payOf(all.days, open, undefined, all.weeks).owed : owed);
  const isLimited = pay.deductions_cents < Math.min(pay.gross_cents, pending_cents);
  return { earned_cents: pay.gross_cents, ...(unpaid && needsRestAnswer(unpaid.days, unpaid.weeks) && { needs_rest_answer: true }), ...(loan_cents > 0 && { loan_cents }), ...((loan_cents > 0 || isLimited) && { deduct_cents: pay.deductions_cents }) };
}

/** `pending_cents` is what is still owed in all the pages: the balance of the worker when the list is of one. Then `earned_cents` is what the days that nobody has paid are worth and, for who can give an advance, `given_on` asks how much could be given that day. */
export async function getAdvances(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const reach = reachOf(person);
  const page = readPage(query);
  const filter = readFields(filters, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  return withOrganization(db, person.organizationId, async (tx) => {
    const { employee_id, given_on } = filter;
    const pending_cents = await pendingAdvances(tx, filter, reach);
    return {
      ...toPage(await listAdvances(tx, page, filter, reach), page, (one) => one.given_on), pending_cents,
      ...(employee_id && (await earnedBy(tx, employee_id, reach, pending_cents))),
      ...(employee_id && given_on && permissions['payroll.write'][person.role] && (await roomOf(tx, (await findRecord(tx, employees, employee_id)) as unknown as Employee, given_on, (await companyDays(tx, person.organizationId, null)).today))),
    };
  });
}

/** Cancels an advance and the money that went out for it, while no pay has returned any of it. Repeating it changes nothing. */
export async function cancelAdvance(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Advance> {
  authorize(person, 'payroll.write');
  const { version, reason } = readFields(cancellation, input, 'Revisa la cancelación.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    // First the worker, in the same order as a new advance.
    await findRecord(tx, employees, (await read(tx, person, id)).employee_id, true);
    const advance = await read(tx, person, id);
    if (advance.cancelled_at && advance.cancelled_by === userId && advance.cancel_reason === reason) return advance;
    if (advance.cancelled_at) throw new AppError('INVALID_TRANSITION', 'Este adelanto ya está cancelado.', undefined, advance);
    if (advance.recovered_cents > 0) throw new AppError('INVALID_TRANSITION', 'Este adelanto ya tiene descuentos en la prenómina. No se puede cancelar.', undefined, advance);
    if (advance.version !== version) throw new AppError('VERSION_CONFLICT', advances.messages.changed, undefined, advance);
    await cancelAdvanceRow(tx, advance.id);
    await cancelExpense(tx, { organizationId, userId }, advance.transaction_id, reason);
    const change = { organizationId, userId, before: { status: 'approved' }, after: { status: 'cancelled', reason } };
    await recordChange(tx, { ...change, action: 'payroll.write', entityType: 'salary_advance', entityId: advance.id, summary: `Canceló un adelanto a ${advance.employee_name}.` });
    await recordChange(tx, { ...change, action: 'expense.update', entityType: 'expense', entityId: advance.transaction_id, summary: `Canceló la salida ${advance.folio}: adelanto a ${advance.employee_name}.` });
    return read(tx, person, advance.id);
  });
}
