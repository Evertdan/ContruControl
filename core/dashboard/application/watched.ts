import type { AuthContext } from '@/core/access/application/get-auth-context';
import { permissions, type Action } from '@/core/shared/permissions';
import type { Reach, Watched } from '@/db/dashboard';

type Person = Pick<AuthContext, 'role' | 'userId' | 'organizationId' | 'projectIds'>;
/** What an action reaches, or nothing if the role cannot do it. */
export function reachIn({ role, projectIds }: Person, action: Action, projectId?: string): Reach | undefined {
  const scope = permissions[action][role];
  return scope && { ...(scope !== 'organization' && { projectIds }), ...(projectId && { projectId }) };
}

/** What each role is told about, as in «Avisos» of docs/08-estados-y-flujos.md. */
export function watchedBy(person: Person, projectId?: string): Watched {
  const { role, userId, organizationId } = person;
  const reachOf = (action: Action) => reachIn(person, action, projectId);
  const equipment = role === 'admin' || role === 'manager' ? reachOf('equipment.write') : undefined;
  return {
    organizationId, userId, isAdmin: role === 'admin', receivable: role === 'manager' ? undefined : reachOf('income.read'), budget: role === 'accountant' ? undefined : reachOf('project.read_costs'),
    attendance: reachOf('attendance.write'), approval: reachOf('expense.approve'), order: reachOf('order.approve'), correction: reachOf('expense.resubmit'),
    low: role === 'manager' || role === 'resident' ? reachOf('inventory.move') : undefined,
    progress: role === 'accountant' ? undefined : reachOf('project.read_costs'),
    failure: equipment, maintenance: equipment,
    stock: role === 'manager' ? reachOf('inventory.adjust') : undefined,
  };
}
