import { formatMxn } from '@/core/shared/money';
import { permissions, roles, type Action, type Role, type Scope } from '@/core/shared/permissions';

/** `true` and `false` are read as yes and no; a text says up to where. */
export type Reach = boolean | string;
const scopes: Record<Scope, Reach> = { organization: true, assigned: 'Sus obras', own: 'Solo los suyos' };
const reachOf = (action: Action, role: Role): Reach => { const scope = permissions[action][role]; return scope ? scopes[scope] : false; };

/** What each role can do, side by side. It comes from the matrix, so it is never out of date. */
export function roleTable(managerLimitCents: number): { label: string; reach: Record<Role, Reach> }[] {
  const row = (label: string, reach: (role: Role) => Reach) => ({ label, reach: Object.fromEntries(roles.map((role) => [role, reach(role)])) as Record<Role, Reach> });
  const plain = (label: string, action: Action) => row(label, (role) => reachOf(action, role));
  return [
    plain('Ver costos y utilidad', 'project.read_costs'),
    plain('Crear cotizaciones', 'quote.create'),
    row('Registrar gastos', (role) => (permissions['expense.create'][role] && permissions['expense.read'][role] === 'own' ? scopes.own : reachOf('expense.create', role))),
    row('Autorizar gastos', (role) => (!permissions['expense.approve'][role] ? false : role === 'admin' ? 'Sin límite' : `Hasta ${formatMxn(BigInt(managerLimitCents)).replace(/\.00$/, '')}`)),
    plain('Pasar lista y bitácora', 'daily_log.create'),
    plain('Ver prenómina', 'payroll.read'),
    plain('Cambiar ajustes', 'organization.update'),
  ];
}
