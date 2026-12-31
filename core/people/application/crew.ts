import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize, authorizeProject, permissions, reaches } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { assignEmployees, listCrew, removeEmployees, type Crew } from '@/db/employees';
import { findProject, touchProject } from '@/db/projects';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { crewChanges } from './employee-input';

type Shown = Omit<Crew, 'assigned' | 'daily_wage_cents' | 'paid_cents'> & { daily_wage_cents?: number; paid_cents?: number };
type CrewOf = { version: number; employees: Shown[]; /** Who else can be assigned, for whoever can do it. */ available?: Shown[] };
type Worker = { id: string; name: string };

async function crewOf(tx: Transaction, person: AuthContext, projectId: string): Promise<CrewOf> {
  const { version } = await findProject(tx, projectId);
  const all = await listCrew(tx, projectId);
  const seesWages = permissions['worker.read_wage'][person.role] !== undefined;
  const seesPaid = seesWages && reaches(person, 'payroll.read', { projectId, createdBy: '' });
  const of = (wanted: boolean) => all.filter(({ assigned }) => assigned === wanted).map(({ assigned, daily_wage_cents, paid_cents, ...rest }): Shown => ({
    ...rest, ...(seesWages && { daily_wage_cents }), ...(seesPaid && assigned && { paid_cents }),
  }));
  return { version, employees: of(true), ...(reaches(person, 'project.update', { projectId, createdBy: '' }) && { available: of(false) }) };
}

export async function getCrew(person: AuthContext, id: string, db: Database = database()): Promise<CrewOf> {
  const projectId = id.toLowerCase();
  authorize(person, 'worker.read');
  authorizeProject(person, 'project.read', projectId);
  return withOrganization(db, person.organizationId, (tx) => crewOf(tx, person, projectId));
}

/** Each worker who comes or goes is a change of their own, so the phones of that project know. The project is already locked. */
export async function moveCrew(tx: Transaction, { organizationId, userId }: AuthContext, project: { id: string; name: string }, added: Worker[], removed: Worker[]): Promise<void> {
  const owner = { organizationId, userId, projectId: project.id };
  if (added.length > 0) await assignEmployees(tx, owner, added.map(({ id }) => id));
  if (removed.length > 0) await removeEmployees(tx, project.id, removed.map(({ id }) => id));
  await touchProject(tx, project.id);
  const change = { ...owner, action: 'worker.write' as const, entityType: 'employee' as const };
  for (const { id, name } of added) await recordChange(tx, { ...change, entityId: id, summary: `Asignó a ${name} a la obra ${project.name}.`, after: { assigned: true } });
  for (const { id, name } of removed) await recordChange(tx, { ...change, entityId: id, summary: `Retiró a ${name} de la obra ${project.name}.`, before: { assigned: true } });
}

/** Leaves exactly these workers in the project. The days that the others worked there stay. */
export async function setCrew(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<CrewOf> {
  const projectId = id.toLowerCase();
  authorizeProject(person, 'project.update', projectId);
  authorize(person, 'worker.write');
  const { version, employees } = readFields(crewChanges, input, 'Revisa el personal de la obra.');
  return withOrganization(db, person.organizationId, async (tx) => {
    const project = await findProject(tx, projectId, true);
    if (project.version !== version) throw new AppError('VERSION_CONFLICT', 'Alguien cambió esta obra. Revisa los datos actuales.', undefined, await crewOf(tx, person, projectId));
    const all = await listCrew(tx, projectId);
    const wanted = new Set(employees);
    if (all.filter((one) => wanted.has(one.id)).length !== wanted.size) throw new AppError('VALIDATION_FAILED', 'Revisa el personal de la obra.', { employees: 'Uno de los trabajadores ya no está activo.' });
    const added = all.filter((one) => wanted.has(one.id) && !one.assigned);
    const removed = all.filter((one) => !wanted.has(one.id) && one.assigned);
    if (added.length + removed.length > 0) await moveCrew(tx, person, project, added, removed);
    return crewOf(tx, person, projectId);
  });
}
