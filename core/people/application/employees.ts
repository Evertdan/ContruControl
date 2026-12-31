import type { AuthContext } from '@/core/access/application/get-auth-context';
import { addDays, formatDay, yearOf } from '@/core/shared/dates';
import { AppError } from '@/core/shared/errors';
import { formatMxn } from '@/core/shared/money';
import { authorize, authorizeProject, permissions } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { always, countEmployees, employees, endStays, findEmployee, lastAttendance, listEmployees, readWages, registeredOn, replaceWages, setEmployeeStatus, type EmployeeFields, type EmployeeReach, type ListedEmployee, type Wage } from '@/db/employees';
import { readLaborRules, type YearlyRules } from '@/db/labor';
import { findWorkWeek } from '@/db/organizations';
import { findProject } from '@/db/projects';
import { createRecord, editRecord, findRecord, type Lines, type Saved } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { readFields } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';
import { belowMinimum, minimumWage, rulesOn, type LaborRules } from '../domain/labor';
import { initialCategories, workerStatuses } from '../domain/worker';
import { moveCrew } from './crew';
import { employeeChanges, employeeQuery, employeeStatus, newEmployee } from './employee-input';

const invalid = 'Revisa los datos del trabajador.';
const wrongField = (field: string, message: string) => new AppError('VALIDATION_FAILED', invalid, { [field]: message });
type Pay = 'daily_wage_cents' | 'overtime_rate_cents' | 'wage_includes_rest' | 'trade';
type Shown = Omit<ListedEmployee, Pay> & Partial<ListedEmployee> & { /** Since when each one; the first one has no day. */ wages?: (Omit<Wage, 'starts_on'> & { starts_on: string | null })[]; /** About the wage that was just saved. */ warnings?: string[] };

/** A resident sees who is in their projects, and never what they earn nor what it depends on. */
export function shownEmployee({ role }: AuthContext, { daily_wage_cents, overtime_rate_cents, wage_includes_rest, trade, ...rest }: ListedEmployee): Shown {
  return permissions['worker.read_wage'][role] ? { ...rest, daily_wage_cents, overtime_rate_cents, wage_includes_rest, trade } : rest;
}

/** The minimum wages for this worker. Nobody guesses the answer about the rest that the company did not give. */
async function readMinimums(tx: Transaction, organizationId: string, { trade, ...fields }: EmployeeFields) {
  const company = await findWorkWeek(tx, organizationId);
  const rules = await readLaborRules(tx);
  const rest_included = fields.wage_includes_rest ?? company.wage_includes_rest ?? false;
  const wageOf = (daily_wage_cents: number) => ({ daily_wage_cents, rest_included, zone: company.wage_zone, trade: trade ?? undefined });
  const least = (cents: number) => `${formatMxn(BigInt(minimumWage(cents, rest_included)))} por día${rest_included ? ', con el descanso incluido' : ''}`;
  return {
    isTrade: !trade || rules.some((one) => Object.hasOwn(one.trade_minimum_cents, trade)),
    /** The highest general minimum of those days that this wage does not reach. */
    missed(cents: number, from: string, to: string): string | undefined {
      const general = (one: LaborRules) => one.minimum_cents[company.wage_zone];
      const first = rulesOn(rules, from);
      const [highest] = [...(first ? [first] : []), ...rules.filter((one) => one.starts_on > from && one.starts_on <= to)].filter((one) => belowMinimum(wageOf(cents), one).general).sort((a, b) => general(b) - general(a));
      return highest && `El sueldo mínimo de tu zona es de ${least(general(highest))}${highest === first ? '' : ` desde el ${formatDay(highest.starts_on)}`}.`;
    },
    /** What does not stop it: less than the minimum of its trade, and a year whose minimums are not known. */
    warnings(today: string): string[] {
      const now = rulesOn(rules, today) as YearlyRules | undefined;
      if (!now) return [];
      return [
        ...(belowMinimum(wageOf(fields.daily_wage_cents), now).trade ? [`El sueldo es menor que el mínimo de su oficio: ${least(now.trade_minimum_cents[trade!]!)}.`] : []),
        ...(yearOf(now.wages_from) < yearOf(today) ? [`Todavía no tenemos los sueldos mínimos de ${yearOf(today)}. Lo comparamos con los de ${yearOf(now.wages_from)}.`] : []),
      ];
    },
  };
}
/** Refuses a wage that is under the general minimum of any day since it starts until today, and tells the rest. */
async function checkMinimum(tx: Transaction, organizationId: string, fields: EmployeeFields, from: string, today: string): Promise<string[]> {
  const minimums = await readMinimums(tx, organizationId, fields);
  if (!minimums.isTrade) throw wrongField('trade', 'Elige un oficio de la lista.');
  const missed = minimums.missed(fields.daily_wage_cents, from, today);
  if (missed) throw wrongField('daily_wage_cents', missed);
  return minimums.warnings(today);
}
const withWarnings = (record: Shown, warnings: string[]): Shown => (warnings.length > 0 ? { ...record, warnings } : record);

function reachOf(person: AuthContext): EmployeeReach {
  const assignedOnly = authorize(person, 'worker.read') !== 'organization';
  return permissions['project.read'][person.role] === 'organization' ? { assignedOnly } : { assignedOnly, projectIds: person.projectIds };
}

async function read(tx: Transaction, person: AuthContext, id: string): Promise<Shown> {
  await findRecord(tx, employees, id); // it also checks the shape of the id
  const found = await findEmployee(tx, id, reachOf(person));
  if (!found) throw new AppError('NOT_FOUND', employees.messages.missing);
  const shown = shownEmployee(person, found);
  if (!permissions['worker.read_wage'][person.role]) return shown;
  const wages = await readWages(tx, id);
  const now = { starts_on: null, daily_wage_cents: found.daily_wage_cents, overtime_rate_cents: found.overtime_rate_cents };
  return { ...shown, wages: wages.length > 0 ? wages.map((one, i) => (i === 0 ? { ...one, starts_on: null } : one)) : [now] };
}

type Sent = Omit<EmployeeFields, 'pays_overtime'> & { pays_overtime?: boolean | undefined };
/** The rate is optional: by law everybody has extra hours. Whoever has none keeps no rate. */
function withTerms<Fields extends Sent>(fields: Fields) {
  const pays_overtime = fields.pays_overtime ?? fields.overtime_rate_cents !== null;
  return { ...fields, pays_overtime, overtime_rate_cents: pays_overtime ? fields.overtime_rate_cents : null };
}

export async function createEmployee(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'worker.write');
  const { id, project_ids, ...sent } = readFields(newEmployee, input, invalid);
  const fields = withTerms(sent);
  for (const projectId of project_ids) authorizeProject(person, 'project.update', projectId);
  return withOrganization(db, person.organizationId, async (tx) => {
    const { record: saved, created } = await createRecord(tx, employees, person, id, fields, `Registró a ${fields.name} en el personal.`);
    const { today } = await companyDays(tx, person.organizationId, null);
    const warnings = created ? await checkMinimum(tx, person.organizationId, fields, today, today) : (await readMinimums(tx, person.organizationId, fields)).warnings(today);
    if (created) await replaceWages(tx, person, id, [{ starts_on: always, ...termsOf(saved) }]);
    if (created) for (const projectId of [...new Set(project_ids)].sort()) await moveCrew(tx, person, await findProject(tx, projectId, true), [{ id, name: fields.name }], []);
    const record = await read(tx, person, id);
    // Sent again with other projects: saying that it worked would hide that the worker is not there.
    if (project_ids.some((projectId) => !record.projects.some((project) => project.id === projectId))) throw new AppError('IDEMPOTENCY_CONFLICT', employees.messages.duplicate);
    return { record: withWarnings(record, warnings), created };
  });
}

type Terms = Omit<Wage, 'starts_on'>;
const termsOf = (one: EmployeeFields): Terms => ({ daily_wage_cents: one.daily_wage_cents, overtime_rate_cents: one.pays_overtime ? one.overtime_rate_cents : null });
const isEqual = (one: Terms, other: Terms) => one.daily_wage_cents === other.daily_wage_cents && one.overtime_rate_cents === other.overtime_rate_cents;
/** Since when the current amount is the same. The wage and the extra hour have their own days. */
const startOf = (wages: Wage[], name: keyof Terms) => wages[wages.findLastIndex((one) => one[name] !== wages.at(-1)![name]) + 1]!.starts_on;
/** These terms from one day until before another, and the others as they were. */
function putTerms(wages: Wage[], terms: Partial<Terms>, from: string, until?: string): Wage[] {
  const days = [...new Set([...wages.map((one) => one.starts_on), from, ...(until ? [until] : [])])].sort();
  const all = days.map((day) => ({ ...wages.findLast((one) => one.starts_on <= day)!, starts_on: day, ...(day >= from && (!until || day < until) && terms) }));
  return all.filter((one, i) => i === 0 || !isEqual(one, all[i - 1]!));
}

type Change = { version: number; wage_from?: string };
/** The history that an edit leaves, and the day that its minimum is checked from. The audit keeps the whole one of before. */
async function planWages(tx: Transaction, person: AuthContext, before: Saved<EmployeeFields>, fields: EmployeeFields, today: string, { version, wage_from }: Change): Promise<{ lines?: Lines; from?: string }> {
  const { id } = before;
  const [old, asked] = [termsOf(before), termsOf(fields)];
  const saved = await readWages(tx, id);
  const registered_on = await registeredOn(tx, id);
  // Whoever is registered after starting to work has lists of before: the wage of the first day is also theirs.
  const dayOf = (day: string) => (day === registered_on ? always : day);
  if (before.version !== version) {
    // Sent again because its answer was lost, or from an old screen: the first one is already saved, and the second one is not.
    const starts = saved.length > 0 ? [startOf(saved, 'daily_wage_cents'), startOf(saved, 'overtime_rate_cents')] : [];
    if (wage_from && isEqual(old, asked) && !starts.includes(dayOf(wage_from))) throw new AppError('VERSION_CONFLICT', employees.messages.changed, undefined, before);
    return {};
  }
  let wages = saved.length > 0 ? saved : [{ starts_on: always, ...old }];
  // An older version of the app wrote only the worker. Nobody knows since when, so it counts from today.
  if (!isEqual(wages.at(-1)!, old)) wages = putTerms(wages, old, today);
  const day = wage_from ?? today;
  const isNewWage = old.daily_wage_cents !== asked.daily_wage_cents;
  const start = startOf(wages, 'daily_wage_cents');
  const isMoved = isEqual(old, asked) && wage_from !== undefined && dayOf(day) !== start;
  if (!isEqual(old, asked) || isMoved) {
    if (day > today) throw wrongField('wage_from', 'La fecha no puede ser futura.');
    if (day < registered_on) throw wrongField('wage_from', `Elige el ${formatDay(registered_on)} o un día posterior: ese día se registró.`);
  }
  if (isMoved) {
    if (start === always) throw wrongField('wage_from', 'Es su primer sueldo: vale desde el principio.');
    // The extra hour moves with the wage only if both started together.
    const both = startOf(wages, 'overtime_rate_cents') === start;
    const only = ({ daily_wage_cents, overtime_rate_cents }: Terms) => ({ daily_wage_cents, ...(both && { overtime_rate_cents }) });
    if (day > start) {
      const previous = wages.findLast((one) => one.starts_on < start)!;
      const last = addDays(day, -1);
      if ((await readMinimums(tx, person.organizationId, fields)).missed(previous.daily_wage_cents, start, last)) throw wrongField('wage_from', `Del ${formatDay(start)} al ${formatDay(last)} volvería a ganar ${formatMxn(BigInt(previous.daily_wage_cents))}, menos que el mínimo de tu zona.`);
      wages = putTerms(wages, only(previous), start, day);
    } else wages = putTerms(wages, only(old), dayOf(day));
  } else if (!isEqual(old, asked)) {
    wages = putTerms(wages, { ...(isNewWage && { daily_wage_cents: asked.daily_wage_cents }), ...(old.overtime_rate_cents !== asked.overtime_rate_cents && { overtime_rate_cents: asked.overtime_rate_cents }) }, dayOf(day));
  }
  const [value, was] = [JSON.stringify(wages), JSON.stringify(saved)];
  return {
    ...(value !== was && { lines: { value, read: async () => was, attach: async (record) => record, save: () => replaceWages(tx, person, id, wages) } }),
    ...((isNewWage || isMoved) && { from: day }),
  };
}

/** What a day already in a list is worth stays in its attendance: a new wage counts for the lists taken from now on. */
export async function editEmployee(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Shown> {
  authorize(person, 'worker.write');
  const { version, wage_from, ...sent } = readFields(employeeChanges, input, invalid);
  const { organizationId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const before = await findRecord(tx, employees, id, true);
    const fields = withTerms({ wage_includes_rest: before.wage_includes_rest, trade: before.trade, ...sent });
    const { today } = await companyDays(tx, organizationId, null);
    const isCurrent = before.version === version;
    const { lines, from } = await planWages(tx, person, before, fields, today, { version, wage_from });
    // An old low wage does not stop any other change, such as a phone number.
    const isChecked = from !== undefined || (isCurrent && (before.wage_includes_rest !== fields.wage_includes_rest || before.trade !== fields.trade));
    const warnings = isChecked ? await checkMinimum(tx, organizationId, fields, from ?? today, today) : isCurrent ? [] : (await readMinimums(tx, organizationId, fields)).warnings(today);
    await editRecord(tx, employees, person, id, version, fields, `Editó a ${fields.name} del personal.`, lines);
    return withWarnings(await read(tx, person, id), warnings);
  });
}

export async function getEmployee(person: AuthContext, id: string, db: Database = database()): Promise<Shown> {
  authorize(person, 'worker.read');
  return withOrganization(db, person.organizationId, (tx) => read(tx, person, id));
}

export async function getEmployees(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const reach = reachOf(person);
  const page = readPage(query);
  const filter = readFields(employeeQuery, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  return withOrganization(db, person.organizationId, async (tx) => {
    const { data, next_cursor } = toPage(await listEmployees(tx, page, filter, reach), page, ({ place }) => place);
    const { categories: used, ...counts } = await countEmployees(tx, reach);
    const all = (kind: keyof typeof used) => [...new Set([...initialCategories[kind], ...used[kind]])];
    const trades = [...new Set((await readLaborRules(tx)).flatMap((one) => Object.keys(one.trade_minimum_cents)))];
    return { data: data.map(({ place: _, ...one }) => shownEmployee(person, one)), next_cursor, counts, categories: { site: all('site'), office: all('office') }, trades };
  });
}

/** Nobody is deleted: with the last day, the history and what is owed stay. Asking for the same state changes nothing. */
export async function changeEmployeeStatus(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Shown> {
  authorize(person, 'worker.write');
  const { status, last_day: asked } = readFields(employeeStatus, input, 'Revisa el cambio de estado.');
  const lastDay = status === 'terminated' ? (asked ?? null) : null;
  const wrong = (message: string) => new AppError('VALIDATION_FAILED', 'Revisa el cambio de estado.', { last_day: message });
  if (status === 'terminated' && !lastDay) throw wrong('Escribe el último día.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const { id: employeeId, name } = await findRecord(tx, employees, id, true);
    const before = await read(tx, person, employeeId);
    if (before.status === status && before.terminated_on === lastDay) return before;
    if (lastDay) {
      if (lastDay > (await companyDays(tx, organizationId, null)).today) throw wrong('El último día no puede ser futuro.');
      const worked = await lastAttendance(tx, employeeId);
      if (worked && worked > lastDay) throw wrong(`${name} tiene pase de lista después de ese día. Corrige la fecha o la lista.`);
    }
    await setEmployeeStatus(tx, employeeId, status, lastDay);
    if (lastDay) await endStays(tx, employeeId, lastDay, before.terminated_on);
    await recordChange(tx, {
      organizationId, userId, action: 'worker.write', entityType: 'employee', entityId: employeeId,
      summary: status === 'terminated' ? `Dio de baja a ${name}.` : before.status === 'terminated' ? `Reingresó a ${name}.` : `Cambió a ${name} de ${workerStatuses[before.status].toLowerCase()} a ${workerStatuses[status].toLowerCase()}.`,
      before: { status: before.status, terminated_on: before.terminated_on }, after: { status, terminated_on: lastDay },
    });
    return read(tx, person, employeeId);
  });
}
