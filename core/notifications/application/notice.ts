import type { Attention } from '@/db/dashboard';
import type { Watch } from '@/db/notifications';
import { describeMatter } from '../domain/attention';

/** What a person reads. The period separates two notices of the same record: a collection warns a week before, and again when it cannot wait. */
export function noticeOf(matter: Attention, today: string): Watch | undefined {
  const { kind, severity, id, date } = matter;
  const common = { severity, entityId: id, ...describeMatter(matter, today) };
  switch (kind) {
    case 'receivable': return { ...common, type: 'receivables', entityType: 'receivable', period: `${severity}:${date}` };
    case 'budget': return { ...common, type: 'projects', entityType: 'budget_category', period: 'over' };
    case 'progress': return { ...common, type: 'projects', entityType: 'project', period: 'progress' };
    case 'attendance': return { ...common, type: 'attendance', entityType: 'project', period: date! };
    case 'approval': return { ...common, type: 'approvals', entityType: 'expense', period: 'pending' };
    case 'order': return { ...common, type: 'approvals', entityType: 'purchase_order', period: 'pending' };
    case 'stock': return { ...common, type: 'stock', entityType: 'material', period: 'negative' };
    case 'low': return { ...common, type: 'stock', entityType: 'material', period: 'low' };
    case 'failure': return { ...common, type: 'equipment', entityType: 'equipment', period: 'failure' };
    case 'maintenance': return { ...common, type: 'equipment', entityType: 'equipment', period: 'maintenance' };
    case 'correction': return undefined; // whoever rejected the expense already told its author
  }
}
