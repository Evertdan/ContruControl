import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { daysBetween, formatDay } from '@/core/shared/dates';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { missingDays } from '@/db/attendance';
import { database, type Database } from '@/db/client';
import { addLines, addSlip, findPeriod, listPeriods, lockPayroll, openAdvances, periods, publishDays, readSlips, receiptDays, releasePeriod, setPeriodStatus, unpaidDays, type Period, type PeriodFields, type Slip } from '@/db/payroll';
import { findProject } from '@/db/projects';
import { createRecord, editRecord } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { optional, readFields } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';
import { payOf, type Pay } from '../domain/payroll';
import { receiptLines } from '../domain/receipt';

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
export type Payslip = { id: string | null; employee_id: string; name: string; category: string; missing_days: string[]; pay: Pay | Slip | null; signed_at: string | null; paid_at: string | null };
/** `seen` only comes in a draft: it changes when the pay of anybody does, even if the total stays. */
export type Payroll = Period & { employees: Payslip[]; net_cents: number; seen?: string };

/** A manager sees only the periods of their projects: one of the whole company also has the others. */
export async function findVisiblePeriod(tx: Transaction, person: AuthContext, id: string, lock = false): Promise<Period> {
  const scope = authorize(person, 'payroll.read');
  const period = z.uuid().safeParse(id).success ? await findPeriod(tx, id, lock) : undefined;
  if (!period || (scope !== 'organization' && !(period.project_id && person.projectIds.includes(period.project_id)))) throw new AppError('NOT_FOUND', periods.messages.missing);
  return period;
}

/** What each person would be paid now. `asked` takes less of the advances of someone, when that was agreed. */
export async function calculate(tx: Transaction, { project_id, starts_on: from, ends_on: to }: Period, asked: ReadonlyMap<string, number> = new Map()) {
  const projectId = project_id ?? undefined;
  const days = Map.groupBy(await unpaidDays(tx, { projectId, from, to }), ({ employee_id }) => employee_id);
  const missing = Map.groupBy(await missingDays(tx, { ...(projectId && { projectId }), from, to }), ({ employee_id }) => employee_id);
  const advances = Map.groupBy(await openAdvances(tx, [...days.keys()]), ({ employee_id }) => employee_id);
  const slips = [...new Set([...days.keys(), ...missing.keys()])].map((id) => {
    const mine = days.get(id) ?? [];
    const { name, category } = (mine[0] ?? missing.get(id)![0])!;
    const result = mine.length > 0 ? payOf(mine, advances.get(id) ?? [], asked.get(id)) : null;
    return { employee_id: id, name, category, missing_days: (missing.get(id) ?? []).map((one) => one.day), pay: result?.pay ?? null, days: mine.map((one) => one.id), charges: result?.charges ?? [], deductions: result?.deductions ?? [] };
  });
  return slips.sort((a, b) => a.name.localeCompare(b.name, 'es') || (a.employee_id < b.employee_id ? -1 : 1));
}

const seenOf = (slips: { employee_id: string; pay: Pay | Slip | null }[]) => createHash('sha256').update(JSON.stringify(slips.map(({ employee_id, pay }) => [employee_id, pay]))).digest('hex');

export async function read(tx: Transaction, period: Period): Promise<Payroll> {
  const employees: Payslip[] = period.status === 'draft'
    ? (await calculate(tx, period)).map(({ employee_id, name, category, missing_days, pay }) => ({ id: null, employee_id, name, category, missing_days, pay, signed_at: null, paid_at: null }))
    : (await readSlips(tx, period.id)).map((slip) => ({ ...slip, missing_days: [] }));
  return { ...period, employees, net_cents: employees.reduce((total, { pay }) => total + (pay?.net_cents ?? 0), 0), ...(period.status === 'draft' && { seen: seenOf(employees) }) };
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
    const net = slips.reduce((total, { pay }) => total + pay!.net_cents, 0);
    if (net !== asked.net_cents) throw new AppError('VERSION_CONFLICT', 'El total cambió. Revísalo antes de cerrar.', undefined, await read(tx, period));
    if (asked.seen !== undefined && asked.seen !== seenOf(asked.deductions.length ? await calculate(tx, period) : slips)) {
      throw new AppError('VERSION_CONFLICT', 'Cambiaron los días o los adelantos de alguien. Revísalos antes de cerrar.', undefined, await read(tx, period));
    }
    for (const { employee_id: employeeId, pay, days, charges, deductions } of slips) {
      const receipt = await addSlip(tx, person, { periodId: period.id, endsOn: period.ends_on, employeeId, pay: pay!, days, charges, deductions });
      // From the days as the receipt reads them, so its lines keep their order.
      await addLines(tx, person, { id: receipt, gross_cents: pay!.gross_cents }, receiptLines(await receiptDays(tx, receipt)));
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
      await publishDays(tx, period.id);
      await releasePeriod(tx, person, period.id);
    }
    await setPeriodStatus(tx, period.id, 'cancelled');
    await recordChange(tx, { ...authorOf(person, period.project_id), action: 'payroll.close', entityType: 'payroll_period', entityId: period.id, summary: 'Canceló una prenómina.', before: { status: period.status }, after: { status: 'cancelled' } });
    return read(tx, await findVisiblePeriod(tx, person, period.id));
  });
}
