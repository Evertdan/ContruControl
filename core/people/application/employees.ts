import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize, authorizeProject, permissions } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { countEmployees, employees, endStays, findEmployee, lastAttendance, listEmployees, setEmployeeStatus, type EmployeeFields, type EmployeeReach, type ListedEmployee } from '@/db/employees';
import { findProject } from '@/db/projects';
import { createRecord, editRecord, findRecord } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { readFields } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';
import { initialCategories, workerStatuses } from '../domain/worker';
import { moveCrew } from './crew';
import { employeeChanges, employeeQuery, employeeStatus, newEmployee } from './employee-input';

const invalid = 'Revisa los datos del trabajador.';
type Shown = Omit<ListedEmployee, 'daily_wage_cents' | 'overtime_rate_cents'> & Partial<ListedEmployee>;

/** A resident sees who is in their projects, and never what they earn. */
export function shownEmployee({ role }: AuthContext, { daily_wage_cents, overtime_rate_cents, ...rest }: ListedEmployee): Shown {
  return permissions['worker.read_wage'][role] ? { ...rest, daily_wage_cents, overtime_rate_cents } : rest;
}

function reachOf(person: AuthContext): EmployeeReach {
  const assignedOnly = authorize(person, 'worker.read') !== 'organization';
  return permissions['project.read'][person.role] === 'organization' ? { assignedOnly } : { assignedOnly, projectIds: person.projectIds };
}

async function read(tx: Transaction, person: AuthContext, id: string): Promise<Shown> {
  await findRecord(tx, employees, id); // it also checks the shape of the id
  const found = await findEmployee(tx, id, reachOf(person));
  if (!found) throw new AppError('NOT_FOUND', employees.messages.missing);
  return shownEmployee(person, found);
}

/** Without overtime there is no rate to keep. */
const withTerms = <Fields extends EmployeeFields>(fields: Fields): Fields => (fields.pays_overtime ? fields : { ...fields, overtime_rate_cents: null });

export async function createEmployee(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'worker.write');
  const { id, project_ids, ...fields } = readFields(newEmployee, input, invalid);
  for (const projectId of project_ids) authorizeProject(person, 'project.update', projectId);
  return withOrganization(db, person.organizationId, async (tx) => {
    const { created } = await createRecord(tx, employees, person, id, withTerms(fields), `Registró a ${fields.name} en el personal.`);
    if (created) for (const projectId of [...new Set(project_ids)].sort()) await moveCrew(tx, person, await findProject(tx, projectId, true), [{ id, name: fields.name }], []);
    const record = await read(tx, person, id);
    // Sent again with other projects: saying that it worked would hide that the worker is not there.
    if (project_ids.some((projectId) => !record.projects.some((project) => project.id === projectId))) throw new AppError('IDEMPOTENCY_CONFLICT', employees.messages.duplicate);
    return { record, created };
  });
}

/** What a day already worked is worth stays in its attendance: a new wage only counts from now on. */
export async function editEmployee(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Shown> {
  authorize(person, 'worker.write');
  const { version, ...fields } = readFields(employeeChanges, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    await editRecord(tx, employees, person, id, version, withTerms(fields), `Editó a ${fields.name} del personal.`);
    return read(tx, person, id);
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
    return { data: data.map(({ place: _, ...one }) => shownEmployee(person, one)), next_cursor, counts, categories: { site: all('site'), office: all('office') } };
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
