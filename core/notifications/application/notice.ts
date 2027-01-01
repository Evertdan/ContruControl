import { formatDay } from '@/core/shared/dates';
import type { Closing } from '@/db/account';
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

const day = 86_400_000;
/** Of a company that somebody asked to close. The last one is what lets it be erased a day later: `db/account.ts`. */
export function closingNotice(organizationId: string, { closes_at, closes_on }: Pick<Closing, 'closes_at' | 'closes_on'>, now: Date): Watch {
  const left = Date.parse(closes_at!) - now.getTime();
  const [step, title] = left <= day ? ['last', 'Último aviso: tus datos se van a borrar'] : left <= 7 * day ? ['week', 'En una semana o menos se borran tus datos'] : ['asked', 'Se pidió cerrar la cuenta'];
  return {
    type: 'account', severity: step === 'asked' ? 'warning' : 'critical', title, entityType: 'account', entityId: organizationId, period: `${closes_at}:${step}`,
    body: `Desde el ${formatDay(closes_on!)} se borra todo lo que capturó la empresa. Descarga tu copia o cancela el cierre en Ajustes, «Datos y cierre».`,
  };
}
