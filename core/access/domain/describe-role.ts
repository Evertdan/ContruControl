import { permissions, type Action, type Role, type Scope } from '@/core/shared/permissions';

export type Line = { label: string; note?: string };
type Topic = {
  label: string;
  /** Each part with its own label, for a role that can do only some. */
  parts: [label: string, action: Action][];
  /** `reach` comes from the matrix; a note adds to it or says something more useful. */
  note?: (role: Role, reach: string) => string | undefined;
};

const reach: Record<Scope, string> = { organization: 'En toda la empresa', assigned: 'En sus obras', own: 'Solo lo suyo' };
const single = (label: string, action: Action, note?: Topic['note']): Topic => ({ label, parts: [[label, action]], note });

const topics: Topic[] = [
  { label: 'Pasar lista y bitácora', parts: [['Pasar lista', 'attendance.write'], ['Llenar y cerrar la bitácora', 'daily_log.create']] },
  single('Registrar gastos', 'expense.create', (role) => (permissions['expense.read'][role] === 'own' ? 'Solo ve los suyos' : undefined)),
  { label: 'Crear y recibir pedidos', parts: [['Crear pedidos', 'order.create'], ['Recibir pedidos', 'order.receive']] },
  single('Crear estimaciones', 'estimate.create', (role) => (permissions['project.read_costs'][role] ? undefined : 'Sin ver el costo')),
  single('Ver contrato, costos y utilidad', 'project.read_costs'),
  single('Ver sueldos', 'worker.read_wage'),
  single('Usar el simulador', 'simulator.use'),
  single('Crear cotizaciones', 'quote.create', (role) => (permissions['quote.update'][role] === 'own' ? 'Solo edita las suyas' : undefined)),
  {
    label: 'Aprobar gastos y pedidos',
    parts: [['Aprobar gastos', 'expense.approve'], ['Aprobar pedidos', 'order.approve']],
    note: (role, reach) => (role === 'manager' ? `Hasta su límite, ${reach.toLowerCase()}` : undefined),
  },
  single('Registrar cobros', 'income.create'),
  single('Cerrar la prenómina', 'payroll.close'),
  { label: 'Cambiar la empresa y su equipo', parts: [['Cambiar los datos de la empresa', 'organization.update'], ['Invitar personas y cambiar su rol', 'team.manage']] },
];

/** What a role can and cannot do, in plain words. What is allowed, and where, comes from the matrix. */
export function describeRole(role: Role): { can: Line[]; cannot: Line[] } {
  const can: Line[] = [];
  const cannot: Line[] = [];
  for (const { label, parts, note } of topics) {
    const scopes = parts.map(([, action]) => permissions[action][role]);
    const together = scopes.every((scope) => scope === scopes[0]);
    for (const [index, scope] of (together ? scopes.slice(0, 1) : scopes).entries()) {
      const text = together ? label : parts[index]![0];
      if (scope) can.push({ label: text, note: note?.(role, reach[scope]) ?? reach[scope] });
      else cannot.push({ label: text });
    }
  }
  return { can, cannot };
}
