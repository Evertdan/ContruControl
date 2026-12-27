import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { daysBetween } from '@/core/shared/dates';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { missingDays } from '@/db/attendance';
import { database, type Database } from '@/db/client';
import { findPeriod, listPeriods, openAdvances, periods, unpaidDays, type Period, type PeriodFields } from '@/db/payroll';
import { findProject } from '@/db/projects';
import { createRecord, editRecord } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { optional, readFields } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';
import { payOf, type Pay } from '../domain/payroll';

const invalid = 'Revisa el periodo.';
const uuid = z.uuid().toLowerCase();
const day = (message: string) => z.iso.date(message).refine((one) => one >= '2000-01-01', message);
const fields = { project_id: optional(z.uuid('Elige una obra o todas.').toLowerCase()).default(null), starts_on: day('Elige la fecha de inicio.'), ends_on: day('Elige la fecha final.') };
const newPeriod = z.strictObject({ id: uuid, ...fields });
const changedPeriod = z.strictObject({ version: z.int().positive(), ...fields });
const filters = z.object({ project_id: uuid.optional(), status: z.enum(['draft', 'closed', 'paid', 'cancelled']).optional() });

/** `pay` is missing for whoever has no day in a list. With `missing_days`, the period cannot be closed. */
export type Payslip = { employee_id: string; name: string; category: string; missing_days: string[]; pay: Pay | null };
export type Payroll = Period & { employees: Payslip[]; net_cents: number };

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

export async function read(tx: Transaction, period: Period): Promise<Payroll> {
  const employees = (await calculate(tx, period)).map(({ employee_id, name, category, missing_days, pay }) => ({ employee_id, name, category, missing_days, pay }));
  return { ...period, employees, net_cents: employees.reduce((total, { pay }) => total + (pay?.net_cents ?? 0), 0) };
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
