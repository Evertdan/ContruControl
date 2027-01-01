import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { daysBetween, formatDay, isWorkday } from '@/core/shared/dates';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { missingDays } from '@/db/attendance';
import { database, type Database } from '@/db/client';
import { readLaborRules } from '@/db/labor';
import { addLines, addPaidDays, addSlip, findPeriod, isCorrected, listPeriods, lockPayroll, openAdvances, periods, publishDays, readSlips, receiptDays, releasePeriod, setPeriodStatus, type Unpaid, unpaidDays, weekDays, type Period, type PeriodFields, type Slip } from '@/db/payroll';
import { findProject } from '@/db/projects';
import { createRecord, editRecord } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { optional, readFields } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';
import { mondayOf, rulesOn } from '../domain/labor';
import { needsRestAnswer, payOf, type Pay, type Weeks } from '../domain/payroll';
import { differenceLines, type Holidays, holidaysOf, receiptLinesByLaw, type ReceiptLine } from '../domain/receipt';

const invalid = 'Revisa el periodo.';
const uuid = z.uuid().toLowerCase();
const day = (message: string) => z.iso.date(message).refine((one) => one >= '2000-01-01', message);
const fields = { project_id: optional(z.uuid('Elige una obra o todas.').toLowerCase()).default(null), starts_on: day('Elige la fecha de inicio.'), ends_on: day('Elige la fecha final.') };
const newPeriod = z.strictObject({ id: uuid, ...fields });
const changedPeriod = z.strictObject({ version: z.int().positive(), ...fields });
const cents = z.int().min(0).max(100_000_000_00);
const closing = z.strictObject({ version: z.int().positive(), net_cents: cents, seen: z.string().max(64).optional(), deductions: z.array(z.strictObject({ employee_id: uuid, amount_cents: cents })).max(500).default([]) });
const cancellation = z.strictObject({ version: z.int().positive() });
const filters = z.object({ project_id: uuid.optional(), status: z.enum(['draft', 'closed', 'paid', 'cancelled']).optional() });

/** `pay` is missing for whoever has no day in a list. With `missing_days`, the period cannot be closed. Only a closed one has receipts, with an id. */
export type Payslip = { id: string | null; employee_id: string; name: string; category: string; missing_days: string[]; pay: Pay | Slip | null; signed_at: string | null; paid_at: string | null; /** In a draft, what it adds to days that were already paid. */ differences?: ReceiptLine[]; /** Only when there are some. */ holidays?: Holidays; /** The Sundays worked by law: no amount has what they add. */ sundays?: string[] };
/** `seen` only comes in a draft: it changes when the pay of anybody does, even if the total stays. With `needs_rest_answer`, nobody said if some wage includes the rest: it is not added, and the period cannot be closed. */
export type Payroll = Period & { employees: Payslip[]; net_cents: number; seen?: string; needs_rest_answer?: true };

/** A manager sees only the periods of their projects: one of the whole company also has the others. */
export async function findVisiblePeriod(tx: Transaction, person: AuthContext, id: string, lock = false): Promise<Period> {
  const scope = authorize(person, 'payroll.read');
  const period = z.uuid().safeParse(id).success ? await findPeriod(tx, id, lock) : undefined;
  if (!period || (scope !== 'organization' && !(period.project_id && person.projectIds.includes(period.project_id)))) throw new AppError('NOT_FOUND', periods.messages.missing);
  return period;
}

/** The days that nobody has paid, by worker, with the weeks that the law looks at. Whoever says what is owed starts here. */
export async function owedDays(tx: Transaction, scope: Parameters<typeof unpaidDays>[1]): Promise<Map<string, { days: Unpaid[]; weeks: Weeks }>> {
  const rules = await readLaborRules(tx);
  const days = await unpaidDays(tx, scope);
  const touched = new Map(days.filter(({ date }) => rulesOn(rules, date)).map(({ employee_id, date }) => [`${employee_id} ${mondayOf(date)}`, { employee_id, monday: mondayOf(date) }]));
  const weeks = Map.groupBy(await weekDays(tx, [...touched.values()]), ({ employee_id }) => employee_id);
  return new Map([...Map.groupBy(days, ({ employee_id }) => employee_id)].map(([id, mine]) => [id, { days: mine, weeks: { rules, includes_rest: mine[0]!.includes_rest, days: weeks.get(id) ?? [], zone: mine[0]!.zone, trade: mine[0]!.trade } }]));
}

/**
 * What each person would be paid now. `asked` takes less of the advances of someone, when that was agreed. An advance given after
 * the period waits for the next one, and it is still owed; those registered before the first rules never waited.
 */
export async function calculate(tx: Transaction, { project_id, starts_on: from, ends_on: to }: Period, asked: ReadonlyMap<string, number> = new Map()) {
  const projectId = project_id ?? undefined;
  const owed = await owedDays(tx, { projectId, from, to });
  const missing = Map.groupBy(await missingDays(tx, { ...(projectId && { projectId }), from, to }), ({ employee_id }) => employee_id);
  const advances = Map.groupBy(await openAdvances(tx, [...owed.keys()]), ({ employee_id }) => employee_id);
  const slips = [...new Set([...owed.keys(), ...missing.keys()])].map((id) => {
    const mine = owed.get(id);
    const { name, category } = (mine?.days[0] ?? missing.get(id)![0])!;
    const { now = [], later = [] } = Object.groupBy(advances.get(id) ?? [], ({ given_on, loan_cents }) => (given_on > to && loan_cents !== null ? 'later' : 'now'));
    const result = mine ? payOf(mine.days, now, asked.get(id), mine.weeks) : null;
    const pay = result && { ...result.pay, pending_advances_cents: later.reduce((all, one) => all + one.pending_cents, result.pay.pending_advances_cents) };
    const differences = differenceLines(result?.by_law ?? [], project_id);
    const holidays = holidaysOf(result?.by_law ?? []);
    const sundays = [...new Set(mine?.days.filter(({ date, day_fraction }) => day_fraction !== '0' && !isWorkday(date) && rulesOn(mine.weeks.rules, date)).map(({ date }) => date))].sort();
    return { ...(differences.length > 0 && { differences }), ...(holidays && { holidays }), ...(sundays.length > 0 && { sundays }), needs_rest_answer: mine !== undefined && needsRestAnswer(mine.days, mine.weeks), employee_id: id, name, category, missing_days: (missing.get(id) ?? []).map((one) => one.day), pay, days: mine?.days.map((one) => one.id) ?? [], charges: result?.charges ?? [], deductions: result?.deductions ?? [], by_law: result?.by_law ?? [] };
  });
  return slips.sort((a, b) => a.name.localeCompare(b.name, 'es') || (a.employee_id < b.employee_id ? -1 : 1));
}

const seenOf = (slips: { employee_id: string; pay: Pay | Slip | null }[]) => createHash('sha256').update(JSON.stringify(slips.map(({ employee_id, pay }) => [employee_id, pay]))).digest('hex');

export async function read(tx: Transaction, period: Period): Promise<Payroll> {
  const slips = period.status === 'draft' ? await calculate(tx, period) : undefined;
  const employees: Payslip[] = slips
    ? slips.map(({ employee_id, name, category, missing_days, pay, differences, holidays, sundays }) => ({ id: null, employee_id, name, category, missing_days, pay, signed_at: null, paid_at: null, ...(differences && { differences }), ...(holidays && { holidays }), ...(sundays && { sundays }) }))
    : (await readSlips(tx, period.id)).map((slip) => ({ ...slip, missing_days: [] }));
  return { ...period, employees, net_cents: employees.reduce((total, { pay }) => total + (pay?.net_cents ?? 0), 0), ...(slips && { seen: seenOf(employees) }), ...(slips?.some((one) => one.needs_rest_answer) && { needs_rest_answer: true }) };
}

/** The project exists and the period is short enough to be paid. */
async function check(tx: Transaction, { project_id, starts_on, ends_on }: PeriodFields) {
  const days = daysBetween(starts_on, ends_on) + 1;
  if (days < 1 || days > 31) throw new AppError('VALIDATION_FAILED', invalid, { ends_on: 'Elige un periodo de hasta 31 días.' });
  if (project_id) await findProject(tx, project_id);
}
const authorOf = ({ organizationId, userId }: AuthContext, projectId: string | null) => ({ organizationId, userId, ...(projectId && { projectId }) });

/** Opens a period, of a project or of all of them. It pays nothing yet: until it is closed, it always shows the lists as they are. */
export async function createPeriod(person: AuthContext, input: unknown, db: Database = database()): Promise<{ record: Payroll; created: boolean }> {
  authorize(person, 'payroll.write');
  const { id, ...period } = readFields(newPeriod, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    await check(tx, period);
    const { created } = await createRecord(tx, periods, authorOf(person, period.project_id), id, period, 'Abrió una prenómina.');
    return { record: await read(tx, await findVisiblePeriod(tx, person, id)), created };
  });
}

/** Other dates or another project, while it is a draft. */
export async function changePeriod(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Payroll> {
  authorize(person, 'payroll.write');
  const { version, ...period } = readFields(changedPeriod, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    const before = await findVisiblePeriod(tx, person, id, true);
    if (before.status !== 'draft') throw new AppError('INVALID_TRANSITION', 'Este periodo ya no es un borrador. No se puede cambiar.', undefined, before);
    await check(tx, period);
    await editRecord(tx, periods, authorOf(person, period.project_id), before.id, version, period, 'Cambió una prenómina.');
    return read(tx, await findVisiblePeriod(tx, person, before.id));
  });
}

export async function getPeriod(person: AuthContext, id: string, db: Database = database()): Promise<Payroll> {
  authorize(person, 'payroll.read');
  return withOrganization(db, person.organizationId, async (tx) => read(tx, await findVisiblePeriod(tx, person, id)));
}

export async function getPeriods(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const projectIds = authorize(person, 'payroll.read') === 'organization' ? undefined : person.projectIds;
  const page = readPage(query);
  const filter = readFields(filters, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  return withOrganization(db, person.organizationId, async (tx) => toPage(await listPeriods(tx, page, { ...filter, projectIds }), page, ({ ends_on }) => ends_on));
}

/**
 * Closes a period: from here its days, advances and costs do not change. `net_cents` is the total that the person
 * saw, and `seen` the pay of each one; if a list or an advance changed any, they look at it again. Repeating it changes nothing.
 */
export async function closePeriod(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Payroll> {
  authorize(person, 'payroll.close');
  const asked = readFields(closing, input, 'Revisa el cierre.');
  const { organizationId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const period = await findVisiblePeriod(tx, person, id, true);
    const agreed = new Map(asked.deductions.map((one) => [one.employee_id, one.amount_cents]));
    // Paying the last receipt moves the version once more: whoever lost the answer can still repeat the closing.
    if ((period.status === 'closed' && period.version === asked.version + 1) || (period.status === 'paid' && period.version === asked.version + 2)) {
      const closed = await read(tx, period);
      // Nobody returns more than what they owe, so more could be asked. With the same total, asking at least what was taken from each one is the same closing.
      const isSame = closed.net_cents === asked.net_cents && closed.employees.every(({ employee_id, pay }) => (agreed.get(employee_id) ?? Infinity) >= pay!.deductions_cents);
      if (isSame) return closed;
      throw new AppError('VERSION_CONFLICT', 'Otra persona ya cerró este periodo con otros importes. Revísalo.', undefined, closed);
    }
    if (period.status !== 'draft') throw new AppError('INVALID_TRANSITION', 'Este periodo ya no es un borrador. No se puede cerrar.', undefined, await read(tx, period));
    if (period.version !== asked.version) throw new AppError('VERSION_CONFLICT', periods.messages.changed, undefined, await read(tx, period));
    const { today } = await companyDays(tx, organizationId, null);
    if (period.ends_on > today) throw new AppError('INVALID_TRANSITION', 'Este periodo todavía no termina.');
    await lockPayroll(tx);
    const slips = await calculate(tx, period, agreed);
    const incomplete = slips.filter(({ missing_days }) => missing_days.length > 0);
    if (incomplete.length > 0) {
      const people = incomplete.length === 1 ? '1 persona tiene' : `${incomplete.length} personas tienen`;
      throw new AppError('ATTENDANCE_INCOMPLETE', `No se puede cerrar todavía. ${people} días sin lista.`, Object.fromEntries(incomplete.map((one) => [one.employee_id, `${one.name}: falta la lista del ${one.missing_days.map(formatDay).join(', ')}.`])));
    }
    if (slips.length === 0) throw new AppError('INVALID_TRANSITION', 'No hay días por pagar en este periodo.');
    if (slips.some((one) => one.needs_rest_answer)) {
      throw new AppError('INVALID_TRANSITION', 'No se puede cerrar todavía. Falta decir si el sueldo por día ya incluye el descanso. Un Admin lo contesta en Ajustes, «Jornada y descanso».', undefined, await read(tx, period));
    }
    const net = slips.reduce((total, { pay }) => total + pay!.net_cents, 0);
    if (net !== asked.net_cents) throw new AppError('VERSION_CONFLICT', 'El total cambió. Revísalo antes de cerrar.', undefined, await read(tx, period));
    if (asked.seen !== undefined && asked.seen !== seenOf(asked.deductions.length ? await calculate(tx, period) : slips)) {
      throw new AppError('VERSION_CONFLICT', 'Cambiaron los días o los adelantos de alguien. Revísalos antes de cerrar.', undefined, await read(tx, period));
    }
    const rules = await readLaborRules(tx);
    for (const { employee_id: employeeId, pay, days, charges, deductions, by_law } of slips) {
      const receipt = await addSlip(tx, person, { periodId: period.id, endsOn: period.ends_on, employeeId, pay: pay!, days, charges, deductions });
      // From the days as the receipt reads them, so its lines keep their order.
      await addLines(tx, person, { id: receipt, gross_cents: pay!.gross_cents }, receiptLinesByLaw(await receiptDays(tx, receipt), by_law, rules, period.project_id));
      await addPaidDays(tx, person, receipt, by_law);
    }
    await publishDays(tx, period.id);
    await setPeriodStatus(tx, period.id, 'closed');
    await recordChange(tx, { ...authorOf(person, period.project_id), action: 'payroll.close', entityType: 'payroll_period', entityId: period.id, summary: 'Cerró una prenómina.', before: { status: 'draft' }, after: { status: 'closed', net_cents: net } });
    return read(tx, await findVisiblePeriod(tx, person, period.id));
  });
}

/** Cancels a period that nobody signed or was paid for, and its days can be paid in another one. */
export async function cancelPeriod(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Payroll> {
  authorize(person, 'payroll.close');
  const { version } = readFields(cancellation, input, 'Revisa la cancelación.');
  return withOrganization(db, person.organizationId, async (tx) => {
    const period = await findVisiblePeriod(tx, person, id, true);
    if (period.status === 'cancelled') return read(tx, period);
    if (period.version !== version) throw new AppError('VERSION_CONFLICT', periods.messages.changed, undefined, await read(tx, period));
    if (period.status !== 'draft') {
      const started = (await readSlips(tx, period.id)).some(({ signed_at, paid_at }) => signed_at || paid_at);
      if (started || period.status === 'paid') throw new AppError('INVALID_TRANSITION', 'Ya hay recibos firmados o pagados. Haz el ajuste en el siguiente periodo.', undefined, await read(tx, period));
      await lockPayroll(tx);
      // Its days would be paid whole again, and the difference is already in the other receipt.
      if (await isCorrected(tx, period.id)) throw new AppError('INVALID_TRANSITION', 'Otro periodo ya pagó una diferencia de estos días. Cancela primero ese periodo. Si ya tiene recibos firmados o pagados, haz el ajuste en el siguiente.', undefined, await read(tx, period));
      await publishDays(tx, period.id);
      await releasePeriod(tx, person, period.id);
    }
    await setPeriodStatus(tx, period.id, 'cancelled');
    await recordChange(tx, { ...authorOf(person, period.project_id), action: 'payroll.close', entityType: 'payroll_period', entityId: period.id, summary: 'Canceló una prenómina.', before: { status: period.status }, after: { status: 'cancelled' } });
    return read(tx, await findVisiblePeriod(tx, person, period.id));
  });
}
