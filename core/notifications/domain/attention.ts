import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';

export type Matter = {
  kind: 'receivable' | 'budget' | 'attendance' | 'approval' | 'order' | 'correction' | 'stock' | 'low' | 'failure' | 'maintenance' | 'progress'; severity: 'critical' | 'warning' | 'info';
  id: string; project_id: string | null; project_name: string | null; title: string; amount_cents: number | null; date: string | null;
};
const joined = (...parts: (string | null | false)[]) => parts.filter(Boolean).join(' · ');

/** How a person reads what needs them, the same in a notice and on the start screen. */
export function describeMatter({ kind, severity, project_name, title, amount_cents, date }: Matter, today: string): { title: string; body: string } {
  const amount = formatMxn(BigInt(amount_cents ?? 0));
  switch (kind) {
    case 'receivable': {
      const late = date! < today;
      return { title: late ? 'Cobro vencido' : severity === 'critical' ? 'Cobro por vencer' : 'Cobro próximo', body: joined(title, amount, `${late ? 'venció' : 'vence'} el ${formatDay(date!)}`) };
    }
    case 'budget': return { title: `${title} excede su presupuesto`, body: joined(project_name, `${amount} arriba`) };
    case 'progress': return { title: 'Avance desfasado', body: joined(project_name, title) };
    case 'attendance': return { title: 'Falta pasar lista', body: title };
    case 'approval': return { title: 'Gasto por autorizar', body: joined(title, amount) };
    case 'order': return { title: 'Pedido por autorizar', body: joined(title, amount) };
    case 'correction': return { title: 'Gasto por corregir', body: joined(title, amount) };
    case 'stock': return { title: 'Existencia negativa', body: title };
    case 'low': return { title: 'Material bajo', body: title };
    case 'failure': return { title: 'Equipo con falla', body: joined(title, project_name) };
    case 'maintenance': return { title: 'Mantenimiento pendiente', body: joined(title, project_name) };
  }
}
