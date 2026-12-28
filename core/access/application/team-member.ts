import { z } from 'zod';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { listTeam, lockMember, setProjects, setRole, touchProjects, type TeamMember } from '@/db/team';
import { withOrganization } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import type { AuthContext } from './get-auth-context.ts';
import { projectsOf, roleField, roleNames } from './team.ts';

const invalid = 'Revisa los datos de la persona.';
const changes = z.strictObject({ version: z.int().positive(), role: roleField, project_ids: z.array(z.uuid().toLowerCase(), 'Elige las obras.').max(5000).transform((ids) => [...new Set(ids)].sort()) });
const shown = ({ user_id: _, ...member }: TeamMember) => ({ ...member, is_me: false });
const facts = ({ role, project_ids }: Pick<TeamMember, 'role' | 'project_ids'>) => ({ role, projects: project_ids.join(' ') });

/** Changes the role and the projects of somebody else. Each request reads them again, so it applies in the next one. */
export async function editMember(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'team.manage');
  const { version, role, project_ids } = readFields(changes, input, invalid);
  const wanted = { role, project_ids: projectsOf(role, project_ids) };
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const { member, isAdmin } = z.uuid().safeParse(id).success ? await lockMember(tx, id, userId, wanted.project_ids) : { member: undefined, isAdmin: true };
    if (!isAdmin) throw new AppError('FORBIDDEN', 'Ya no puedes cambiar a tu equipo.');
    if (!member) throw new AppError('NOT_FOUND', 'Esta persona ya no está en tu equipo.');
    if (member.user_id === userId) throw new AppError('FORBIDDEN', 'No puedes cambiar tu propio rol. Pídelo a otro Admin.');
    if (JSON.stringify(facts(member)) === JSON.stringify(facts(wanted))) return shown(member);
    if (member.version !== version) throw new AppError('VERSION_CONFLICT', 'Alguien cambió a esta persona. Revisa los datos actuales.', undefined, shown(member));
    await setRole(tx, id, role);
    if (!(await setProjects(tx, person, id, wanted.project_ids))) throw new AppError('VALIDATION_FAILED', invalid, { project_ids: 'Una de las obras ya no existe.' });
    const [had, has] = [new Set(member.project_ids), new Set(wanted.project_ids)];
    await touchProjects(tx, [...had.symmetricDifference(has)]);
    const summary = member.role === role ? `Cambió las obras de ${member.email}.` : `Cambió el rol de ${member.email} a ${roleNames[role]}.`;
    await recordChange(tx, { organizationId, userId, action: 'team.manage', entityType: 'organization', entityId: organizationId, summary, before: facts(member), after: facts(wanted) });
    return shown((await listTeam(tx, id))[0]!);
  });
}
