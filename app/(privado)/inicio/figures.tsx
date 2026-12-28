import Link from 'next/link';
import { periodName } from '@/core/finance/domain/period-name';
import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import type { Home } from './use-dashboard';

const money = (cents: number) => formatMxn(BigInt(cents));
const count = (total: number, one: string, many: string) => `${total} ${total === 1 ? one : many}`;

/** The flow is what came in less what went out. It is not called a profit. */
export function Amounts({ money: { current, previous, receivable }, today }: { money: NonNullable<Home['money']>; today: string }) {
  const change = current.flow_cents - previous.flow_cents;
  return (
    <>
      <section className="cc-flow" aria-labelledby="flow">
        <h2 id="flow">Flujo {periodName(current)}</h2>
        <strong className="cc-flow__total">{money(current.flow_cents)}</strong>
        <p>{change === 0 ? 'Igual que el periodo anterior' : `${money(Math.abs(change))} ${change > 0 ? 'más' : 'menos'} que el periodo anterior`}</p>
        <dl className="cc-figures">
          <div><dt>Cobrado</dt><dd><strong>{money(current.cash_in_cents)}</strong></dd><dd className="cc-figures__note">{count(current.cash_in_count, 'cobro', 'cobros')}</dd></div>
          <div><dt>Gastado</dt><dd><strong>{money(current.cash_out_cents)}</strong></dd><dd className="cc-figures__note">{count(current.cash_out_count, 'gasto aprobado', 'gastos aprobados')}</dd></div>
          <div>
            <dt>Por cobrar</dt><dd><strong>{money(receivable.total_cents)}</strong></dd>
            {receivable.overdue_cents > 0 ? <dd className="cc-figures__note">{money(receivable.overdue_cents)} ya vencidos</dd>
              : receivable.next_due_date && <dd className="cc-figures__note">Lo próximo vence {receivable.next_due_date === today ? 'hoy' : `el ${formatDay(receivable.next_due_date)}`}</dd>}
          </div>
        </dl>
      </section>
      <p className="cc-note">El flujo no es utilidad: incluye anticipos de trabajo por hacer.</p>
    </>
  );
}

/** Who works and with what. Each part only for who can see it. */
export function Team({ people, equipment }: Pick<Home, 'people' | 'equipment'>) {
  return (
    <div className="cc-columns">
      {people && (
        <section className="cc-card cc-section" aria-labelledby="people">
          <div className="cc-split"><h2 id="people">Personal</h2><Link href="/personal">Ver personal</Link></div>
          <dl className="cc-facts">
            <div><dt>En obra</dt><dd>{people.site}</dd></div>
            <div><dt>En oficina</dt><dd>{people.office}</dd></div>
            {people.payroll_to_pay_cents !== null && <div><dt>Nómina por pagar</dt><dd>{money(people.payroll_to_pay_cents)}</dd></div>}
          </dl>
        </section>
      )}
      {equipment && (
        <section className="cc-card cc-section" aria-labelledby="equipment">
          <div className="cc-split"><h2 id="equipment">Herramienta y equipo</h2><Link href="/equipos" prefetch={false}>Ver equipos</Link></div>
          <dl className="cc-facts">
            <div><dt>En uso</dt><dd>{equipment.in_use}</dd></div>
            <div><dt>Disponible</dt><dd>{equipment.available}</dd></div>
            <div><dt>En reparación</dt><dd>{equipment.in_repair}</dd></div>
          </dl>
        </section>
      )}
    </div>
  );
}
