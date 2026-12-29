import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import type { Attention } from '@/db/dashboard';
import type { Watch } from '@/db/notifications';

const joined = (...parts: (string | null | false)[]) => parts.filter(Boolean).join(' · ');

/** What a person reads. The period separates two notices of the same record: a collection warns a week before, and again when it cannot wait. */
export function noticeOf({ kind, severity, id, project_name, title, amount_cents, date }: Attention, today: string): Watch | undefined {
  const amount = formatMxn(BigInt(amount_cents ?? 0));
  const common = { severity, entityId: id };
  switch (kind) {
    case 'receivable': {
      const late = date! < today;
      return { ...common, type: 'receivables', entityType: 'receivable', period: `${severity}:${date}`, title: late ? 'Cobro vencido' : severity === 'critical' ? 'Cobro por vencer' : 'Cobro próximo', body: joined(title, amount, `${late ? 'venció' : 'vence'} el ${formatDay(date!)}`) };
    }
    case 'budget':
      return { ...common, type: 'projects', entityType: 'budget_category', period: 'over', title: `${title} excede su presupuesto`, body: joined(project_name, `${amount} arriba`) };
    case 'progress':
      return { ...common, type: 'projects', entityType: 'project', period: 'progress', title: 'Avance desfasado', body: joined(project_name, title) };
    case 'attendance':
      return { ...common, type: 'attendance', entityType: 'project', period: date!, title: 'Falta pasar lista', body: title };
    case 'approval':
      return { ...common, type: 'approvals', entityType: 'expense', period: 'pending', title: 'Gasto por autorizar', body: joined(title, amount) };
    case 'order':
      return { ...common, type: 'approvals', entityType: 'purchase_order', period: 'pending', title: 'Pedido por autorizar', body: joined(title, amount) };
    case 'stock':
      return { ...common, type: 'stock', entityType: 'material', period: 'negative', title: 'Existencia negativa', body: title };
    case 'low':
      return { ...common, type: 'stock', entityType: 'material', period: 'low', title: 'Material bajo', body: title };
    case 'failure':
      return { ...common, type: 'equipment', entityType: 'equipment', period: 'failure', title: 'Equipo con falla', body: joined(title, project_name) };
    case 'maintenance':
      return { ...common, type: 'equipment', entityType: 'equipment', period: 'maintenance', title: 'Mantenimiento pendiente', body: joined(title, project_name) };
    case 'correction':
      return undefined; // whoever rejected the expense already told its author
  }
}
