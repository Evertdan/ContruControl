'use client';
import Link from 'next/link';
import { Screen } from '@/components/navigation/screen';
import { BroughtAt } from '@/components/offline/brought-at';
import { useOffline, useOwnExpenses, useRecords } from '@/components/offline/sync';
import { Badge, type Tone } from '@/components/ui/badge';
import { Icon, type IconName } from '@/components/ui/icon';
import { LoadingList, Message } from '@/components/ui/states';
import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import type { OwnExpense } from '@/lib/offline/expenses';

export const expenseStates: Record<OwnExpense['status'], { label: string; tone: Tone; icon: IconName }> = {
  waiting: { label: 'Por subir', tone: 'warning', icon: 'cloud' },
  refused: { label: 'No se pudo subir', tone: 'error', icon: 'warning' },
  pending: { label: 'Por autorizar', tone: 'warning', icon: 'clock' },
  approved: { label: 'Aprobado', tone: 'success', icon: 'check' },
  rejected: { label: 'Rechazado', tone: 'error', icon: 'warning' },
  cancelled: { label: 'Cancelado', tone: 'neutral', icon: 'close' },
};

/** What this person captured, from the phone: it is the same with and without a signal. */
export function OwnExpenses() {
  const { state, isUnavailable } = useOffline();
  const own = useOwnExpenses();
  const projects = useRecords<{ id: string; name: string }>('project');
  // The first download is still on its way: nothing yet does not mean that there is nothing.
  const isArriving = !own || (own.length === 0 && (state === undefined || state === 'syncing'));
  const detail = (one: OwnExpense) => [formatDay(one.occurred_on), projects?.find(({ id }) => id === one.project_id)?.name, one.status === 'pending' && (one.required_approver === 'admin' ? 'autoriza un administrador' : 'autoriza tu gerente')].filter(Boolean).join(' · ');
  return (
    <Screen title="Mis gastos" subtitle="Solo ves los que tú registras" back="/inicio" needs="expense.read">
      {isUnavailable ? <Message error title="Este navegador no puede guardar tus capturas" detail="Actualízalo, o sal del modo privado, e intenta de nuevo." />
        : isArriving ? <LoadingList label="Cargando tus gastos" />
        : own.length === 0 ? <Message title="Aún no registras gastos" detail="Captura el primero, aunque no tengas señal." />
        : (
          <section className="cc-card cc-list" aria-label="Gastos">
            <ul>
              {own.map((one) => {
                const { label, tone, icon } = expenseStates[one.status];
                return (
                  <li key={one.id}>
                    <span className="cc-list__icon cc-tone--neutral"><Icon name="wallet" size={24} /></span>
                    <div className="cc-grow">
                      {one.status === 'waiting' ? <strong>{one.description}</strong> : <Link href={one.status === 'refused' ? `/pendientes/gasto?id=${one.id}` : `/finanzas/${one.id}`}><strong>{one.description}</strong></Link>}
                      <span className="cc-note cc-block">{detail(one)}</span>
                      <Badge tone={tone} icon={icon}>{label}</Badge>
                      {one.problem && <span className="cc-note cc-block">{one.problem}</span>}
                    </div>
                    <strong>{formatMxn(BigInt(one.total_cents))}</strong>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      {!isArriving && own && own.length > 0 && <BroughtAt onlyWithoutSignal />}
      {!isArriving && own && own.length > 0 && <p className="cc-note">Aparecen los de los últimos 60 días y los que esperan en este dispositivo.</p>}
      {!isUnavailable && <Link className="cc-btn cc-btn--primary" href="/finanzas/gasto">Registrar gasto</Link>}
    </Screen>
  );
}
