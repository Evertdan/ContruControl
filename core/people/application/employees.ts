import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize, permissions } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { countEmployees, employees, findEmployee, listEmployees, type EmployeeFields, type EmployeeReach, type ListedEmployee } from '@/db/employees';
import { createRecord, editRecord, findRecord } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';
import { initialCategories } from '../domain/worker';
import { employeeChanges, employeeQuery, newEmployee } from './employee-input';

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
  const { id, ...fields } = readFields(newEmployee, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    const { created } = await createRecord(tx, employees, person, id, withTerms(fields), `Registró a ${fields.name} en el personal.`);
    return { record: await read(tx, person, id), created };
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
