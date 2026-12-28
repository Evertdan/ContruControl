import type { AuthContext } from '@/core/access/application/get-auth-context';
import { stayWithinPlan } from '@/core/billing/application/subscription';
import { AppError } from '@/core/shared/errors';
import { authorizeProject } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { findProject, setProjectStatus, type SavedProject } from '@/db/projects';
import { withOrganization } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { statusChange } from './project-input.ts';

type Status = SavedProject['status'];
/** From each state, where it can go and what the activity says. Cancelling is final. */
const moves: Record<Status, Partial<Record<Status, string>>> = {
  active: { suspended: 'Suspendió', completed: 'Terminó', cancelled: 'Canceló' },
  suspended: { active: 'Reactivó', cancelled: 'Canceló' },
  completed: { active: 'Reabrió' },
  cancelled: {},
};
const names: Record<Status, string> = { active: 'activa', suspended: 'suspendida', completed: 'terminada', cancelled: 'cancelada' };

/** Asking for the state that it already has changes nothing. */
export async function changeStatus(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<SavedProject> {
  const projectId = id.toLowerCase();
  authorizeProject(person, 'project.update', projectId);
  const { status, reason } = readFields(statusChange, input, 'Revisa el cambio de estado.');
  const { organizationId, userId, role } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const project = await findProject(tx, projectId, true);
    if (project.status === status) return project;
    const verb = moves[project.status][status];
    if (!verb) throw new AppError('INVALID_TRANSITION', `Una obra ${names[project.status]} no puede pasar a ${names[status]}.`);
    if (project.status === 'completed' && role !== 'admin') throw new AppError('FORBIDDEN', 'Solo un Admin puede reabrir una obra terminada.');
    await setProjectStatus(tx, projectId, status, reason);
    if (status === 'active') await stayWithinPlan(tx, organizationId, 'projects');
    await recordChange(tx, {
      organizationId, userId, projectId, action: 'project.update', entityType: 'project', entityId: projectId, summary: `${verb} la obra ${project.name}.`,
      before: { status: project.status, status_reason: project.status_reason }, after: { status, status_reason: reason },
    });
    return findProject(tx, projectId);
  });
}
