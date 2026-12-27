import { z } from 'zod';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { findRevocation, listTeam, lockMember, revokeMember, setProjects, setRole, touchProjects } from '@/db/team';
import { withOrganization } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import type { AuthContext } from './get-auth-context.ts';
import { projectsOf } from './team.ts';

const invalid = 'Revisa quién recibe las obras.';
const body = z.strictObject({ transfer_to: z.uuid('Elige quién recibe sus obras.').toLowerCase().nullable() });

/**
 * Takes the access away. Each request reads the membership again, so the next one is refused and the phone erases its data.
 * Whoever receives the projects keeps the ones they had. Nobody takes out themselves, so there always is an Admin.
 */
export async function revoke(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<void> {
  authorize(person, 'team.manage');
  const { transfer_to } = readFields(body, input, invalid);
  const { organizationId, userId } = person;
  const missing = () => new AppError('NOT_FOUND', 'Esta persona ya no está en tu equipo.');
  if (!z.uuid().safeParse(id).success) throw missing();
  await withOrganization(db, organizationId, async (tx) => {
    const { member, isAdmin } = await lockMember(tx, id, userId, [], transfer_to);
    if (!isAdmin) throw new AppError('FORBIDDEN', 'Ya no puedes cambiar a tu equipo.');
    if (!member) {
      const before = await findRevocation(tx, id, userId, transfer_to);
      if (before?.is_same) return; // the answer of the first time was lost
      throw before ? new AppError('INVALID_TRANSITION', 'Otra persona ya le quitó el acceso. Revisa en tu equipo quién recibió sus obras.') : missing();
    }
    if (member.user_id === userId) throw new AppError('FORBIDDEN', 'No puedes quitar tu propio acceso. Pídelo a otro Admin.');
    const ids = member.project_ids;
    const heir = transfer_to && transfer_to !== member.id ? (await listTeam(tx, transfer_to))[0] : undefined;
    if (ids.length > 0 && heir?.status !== 'active') throw new AppError('VALIDATION_FAILED', invalid, { transfer_to: 'Elige quién recibe sus obras.' });
    if (ids.length > 0 && heir) {
      await setProjects(tx, person, heir.id, projectsOf(heir.role, [...new Set([...heir.project_ids, ...ids])]));
      await setRole(tx, heir.id, heir.role); // a new version of whoever receives them, and of the projects
    }
    await touchProjects(tx, ids);
    await setProjects(tx, person, id, []);
    await revokeMember(tx, id);
    const summary = `Quitó el acceso de ${member.email}${ids.length > 0 && heir ? ` y pasó sus obras a ${heir.email}` : ''}.`;
    await recordChange(tx, { organizationId, userId, action: 'team.manage', entityType: 'organization', entityId: organizationId, summary, before: { status: 'active', projects: ids.join(' ') }, after: { status: 'revoked', projects: '', member: id, transfer_to } });
  });
}
