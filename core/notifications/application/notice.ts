import type { Closing } from '@/core/account/application/closing';
import { formatDay } from '@/core/shared/dates';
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

const where = 'Ajustes, «Datos y cierre»';
const titles = { asked: 'Se pidió cerrar la cuenta', week: 'En una semana o menos se borran tus datos', last: 'Último aviso: tus datos se van a borrar' };
/** Of a company that somebody asked to close. When the last two go out decides when it can be erased: `core/account/domain/schedule.ts`. Without `erases_on` nothing will be erased for now. */
export function closingNotice(organizationId: string, { closes_at, erases_on, step, has_started }: Pick<Closing, 'closes_at' | 'erases_on' | 'step' | 'has_started'>): Watch {
  const common = { type: 'account', entityType: 'account', entityId: organizationId } as const;
  if (has_started) return { ...common, severity: 'critical', title: 'El borrado de los datos ya empezó', body: 'Ya no se puede cancelar el cierre de la cuenta.', period: `${closes_at}:started` };
  return {
    ...common, severity: step === 'asked' ? 'warning' : 'critical', title: titles[step], period: `${closes_at}:${step}`,
    body: erases_on
      ? `Desde el ${formatDay(erases_on)} se borra todo lo que capturó la empresa, y las cuentas de las personas que no estén en otra. Descarga tu copia o cancela el cierre en ${where}.`
      : `La cuenta queda en proceso de cierre. Por ahora no se borra nada: conservamos los datos y solo se borrarán después de un nuevo aviso. Puedes cancelar el cierre cuando quieras en ${where}.`,
  };
}
