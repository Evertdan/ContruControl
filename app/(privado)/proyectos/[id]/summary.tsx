'use client';
import type { ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Progress } from '@/components/ui/progress';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { profitLeavesOut } from '@/core/shared/legends';
import { formatMxn } from '@/core/shared/money';
import type { TaxKind } from '@/core/shared/tax-kind';
import { StatusBadge } from '../project-status';
import { BudgetTable, type Report } from './presupuesto/line';
import { useIsDesktop } from './use-project-header';

type Money = {
  tax_kind?: TaxKind; is_out_of_step: boolean; estimated_profit_cents: number | null; physical_progress: string | null; financial_progress: string; pending_expenses: { count: number; total_cents: number }; cash: { in_cents: number; out_cents: number; flow_cents: number };
  /** What is charged apart from the contract. */ extras_cents?: number; /** Only of a cancelled project. */ owed?: { receivable_cents: number; payable_cents: number };
} & Record<'contract_cents' | 'budget_cents' | 'spent_cents' | 'committed_cents' | 'available_cents', number>;

const money = (cents: number) => formatMxn(BigInt(cents));
/** How many points were collected above what was done, like the percentages of the screen. */
const ahead = ({ physical_progress: done, financial_progress: collected }: Money) => (done === null ? 0 : Math.round(Number(collected) * 100) - Math.round(Number(done) * 100));

/** How the project goes and its money. Profit, cost and flow are different things, so each one has its name. */
export function Summary({ id, children }: { id: string; /** What a phone has between the progress and the cash. */ children: ReactNode }) {
  const isDesktop = useIsDesktop();
  const { status, data, reload } = useLoad<Money>(`/api/projects/${id}/summary`);
  const budget = useLoad<Report>(`/api/projects/${id}/budget-report`).data;
  // «Sin partida» is always there, also when nothing was planned or spent.
  const hasLines = budget?.lines.some((one) => one.id !== null || one.spent_cents !== 0 || one.committed_cents !== 0);
  if (!data) return <>{status === undefined ? <LoadingList label="Cargando el dinero de la obra" /> : <LoadProblem status={status} title="No pudimos cargar el dinero de la obra" onRetry={reload} />}{children}</>;
  const points = ahead(data);
  const facts = (rows: [string, number][]) => rows.map(([label, cents]) => <div key={label}><dt>{label}</dt><dd>{money(cents)}</dd></div>);
  const { cash, owed, extras_cents: extras = 0 } = data;
  const waiting = data.pending_expenses.count > 0 && <p className="cc-note">{data.pending_expenses.count === 1 ? 'Hay 1 gasto' : `Hay ${data.pending_expenses.count} gastos`} por autorizar: {money(data.pending_expenses.total_cents)}. Todavía no se suman.</p>;
  const isExempt = data.tax_kind === 'exempt';
  const exempt = isExempt && <p className="cc-note">Lo que cobras de esta obra es exento de IVA.</p>;
  return (
    <>
      <div className="cc-grid">
        <section className="cc-card cc-section cc-top" aria-labelledby="progress">
          <h2 id="progress">Avance</h2>
          {data.is_out_of_step && <p><StatusBadge status="active" isOutOfStep /></p>}
          <Progress label="Ejecutado" tone="done" value={data.physical_progress} />
          <Progress label="Cobrado" tone="collected" value={data.financial_progress} />
          {points > 0 && <Alert tone="warning">Cobraste {points} {points === 1 ? 'punto' : 'puntos'} más de lo ejecutado. Ese dinero aún no es utilidad.</Alert>}
          {data.is_out_of_step && points < 0 && <Alert tone="warning">Ejecutaste {-points} puntos más de lo cobrado. Revisa qué falta por estimar o cobrar.</Alert>}
        </section>
        {owed ? (
          <section className="cc-card cc-section" aria-labelledby="result">
            <h2 id="result">{isExempt ? 'Resultado' : 'Resultado, con IVA'}</h2>
            <dl className="cc-facts">{facts([['Cobrado', cash.in_cents], ['Gastado', cash.out_cents], ['Por cobrar', owed.receivable_cents], ['Por pagar', owed.payable_cents]])}</dl>
            {exempt}
            {waiting}
          </section>
        ) : (
          <section className="cc-card cc-section" aria-labelledby="money">
            <h2 id="money">{isDesktop ? 'Dinero de la obra' : 'Dinero'}</h2>
            <dl className="cc-facts">
              {facts([['Contrato', data.contract_cents], ['Costo presupuestado', data.budget_cents], ['Ejercido', data.spent_cents], ['Comprometido', data.committed_cents], ['Disponible', data.available_cents]])}
              <div className="cc-facts__total"><dt>Utilidad estimada</dt><dd>{data.estimated_profit_cents === null ? 'Sin presupuesto' : money(data.estimated_profit_cents)}</dd></div>
            </dl>
            <p className="cc-note">El contrato va sin IVA. El presupuesto y el costo solo suman el IVA que no se recupera.</p>
            {data.estimated_profit_cents !== null && <p className="cc-note">{profitLeavesOut}</p>}
            {extras > 0 && data.estimated_profit_cents !== null && <p className="cc-note">No suma {money(extras)} de trabajos que se cobran aparte del contrato.</p>}
          </section>
        )}
      </div>
      {children}
      {budget && hasLines && (
        <div className="cc-only-desktop">
          <section className="cc-card cc-work cc-work-table">
            <div className="cc-split"><h2>Presupuesto por partida</h2><p className="cc-note">Importes en MXN</p></div>
            <BudgetTable id={id} data={budget} />
          </section>
        </div>
      )}
      {!owed && (
        <div className="cc-grid">
          <section className="cc-card cc-section" aria-labelledby="cash">
            <h2 id="cash">{isExempt ? 'Flujo de efectivo' : 'Flujo de efectivo, con IVA'}</h2>
            <dl className="cc-facts">
              {facts([['Entró', data.cash.in_cents], ['Salió', data.cash.out_cents]])}
              <div className="cc-facts__total"><dt>Flujo</dt><dd>{money(data.cash.flow_cents)}</dd></div>
            </dl>
            {exempt}
            {waiting}
          </section>
        </div>
      )}
    </>
  );
}
