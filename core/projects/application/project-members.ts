import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorizeProject, reaches } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { addMembers, findProject, knownMembers, listPeople, removeMembers, touchProject, type ProjectPerson } from '@/db/projects';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { projectMembers } from './project-input.ts';

const changes = z.strictObject({ version: z.int().positive(), members: projectMembers.unwrap() });
type Shown = Omit<ProjectPerson, 'assigned'>;
type People = { version: number; members: Shown[]; /** Who else can be assigned, for whoever can do it. */ available?: Shown[] };

async function people(tx: Transaction, person: AuthContext, projectId: string): Promise<People> {
  const { version } = await findProject(tx, projectId);
  const all = await listPeople(tx, projectId);
  const of = (wanted: boolean) => all.filter(({ assigned }) => assigned === wanted).map(({ assigned: _, ...shown }) => shown);
  return { version, members: of(true), ...(reaches(person, 'project.update', { projectId, createdBy: '' }) && { available: of(false) }) };
}

export async function getMembers(person: AuthContext, id: string, db: Database = database()): Promise<People> {
  const projectId = id.toLowerCase();
  authorizeProject(person, 'project.read', projectId);
  return withOrganization(db, person.organizationId, (tx) => people(tx, person, projectId));
}

/** Leaves exactly these people in the project. Whoever is taken out stops seeing it in their next request. */
export async function setMembers(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<People> {
  const projectId = id.toLowerCase();
  authorizeProject(person, 'project.update', projectId);
  const { version, members } = readFields(changes, input, 'Revisa las personas de la obra.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const project = await findProject(tx, projectId, true);
    const before = await people(tx, person, projectId);
    if (project.version !== version) throw new AppError('VERSION_CONFLICT', 'Alguien cambió esta obra. Revisa los datos actuales.', undefined, before);
    const had = new Set(before.members.map((member) => member.id));
    const wanted = new Set(members);
    const added = [...wanted].filter((member) => !had.has(member));
    const removed = [...had].filter((member) => !wanted.has(member));
    if (added.length + removed.length === 0) return before;
    if (added.length > 0 && (await knownMembers(tx, added)) !== added.length) throw new AppError('VALIDATION_FAILED', 'Revisa las personas de la obra.', { members: 'Una de las personas ya no está en tu equipo.' });
    const owner = { organizationId, userId, projectId };
    if (added.length > 0) await addMembers(tx, owner, added);
    if (removed.length > 0) await removeMembers(tx, projectId, removed);
    await touchProject(tx, projectId);
    await recordChange(tx, {
      ...owner, action: 'project.update', entityType: 'project', entityId: projectId, summary: `Cambió las personas de la obra ${project.name}.`,
      before: { members: [...had].sort().join(' ') }, after: { members: [...wanted].sort().join(' ') },
    });
    return people(tx, person, projectId);
  });
}
