'use client';
import { useToday } from '@/components/navigation/today';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useList } from '@/components/use-list';
import { useLoad } from '@/components/use-load';
import { monthPeriod, type Period } from '@/core/finance/domain/period';
import { formatDay } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import { type ListedMovement, MovementList } from './movement-list';
import { type Filter, noFilter } from './movimientos/empty-filter';
import { Filters } from './movimientos/filters';
import { money } from './movement-status';
import { OwnExpenses } from './own-expenses';
import { ChoosePeriod, periodTitle } from './period';

type Flow = Period & Record<'cash_in_cents' | 'cash_in_count' | 'cash_out_cents' | 'cash_out_count' | 'flow_cents', number>;
type Owed = { total_cents: number; overdue_cents: number; next_due_date: string | null };
type Summary = { current: Flow; previous: Flow; receivable: Owed; payable: Owed };
const isMonth = ({ from, to }: Period) => monthPeriod(from).from === from && monthPeriod(from).to === to;

const count = (total: number, one: string, many: string) => `${total} ${total === 1 ? one : many}`;

/** Who does not see incomes finds here only what they captured. */
export function Finance() {
  const { organization: { role } } = useMember();
  return permissions['income.read'][role] ? <Panel /> : <OwnExpenses />;
}

function Panel() {
  const { organization: { role } } = useMember();
  const today = useToday();
  const [period, setPeriod] = useState<Period>(() => monthPeriod(today));
  const [isChoosing, setIsChoosing] = useState(false);
  const { status, data, reload } = useLoad<Summary>(`/api/finance/summary?from=${period.from}&to=${period.to}`);
  const where = permissions['income.read'][role] === 'organization' ? 'todas las obras' : 'tus obras';
  const add = <Link className="cc-btn cc-btn--primary" href="/finanzas/gasto"><Icon name="add" />Registrar gasto</Link>;
  const income = permissions['income.create'][role] && <Link className="cc-btn cc-btn--secondary" href="/finanzas/ingreso"><Icon name="add" />Registrar ingreso</Link>;
  const reports = permissions['project.read_costs'][role] && <Link className="cc-btn cc-btn--secondary" href="/reportes"><Icon name="file" />Reportes</Link>;
  return (
    <Screen title="Finanzas" subtitle={`${periodTitle(period)}, ${where}`} needs="income.read" action={<>{reports}{income}{add}</>}>
      <div className="cc-row">
        <Button variant="secondary" onClick={() => setIsChoosing(true)}>Elegir periodo</Button>
      </div>
      {isChoosing && <ChoosePeriod period={period} today={today} onChange={(one) => { setPeriod(one); setIsChoosing(false); }} onClose={() => setIsChoosing(false)} />}
      {status === undefined && !data && <LoadingList label="Cargando el flujo" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar tus finanzas" onRetry={reload} />}
      {data && <Flow summary={data} />}
      <div className="cc-company">
        {data && <Amounts summary={data} />}
        <div className="cc-company__main"><Latest /></div>
      </div>
      <div className="cc-only-phone">{reports}{income}{add}</div>
    </Screen>
  );
}

function Flow({ summary: { current, previous } }: { summary: Summary }) {
  return (
    <>
      <section className="cc-card cc-figures cc-figures__main" aria-labelledby="flow">
        <div>
          <h2 id="flow" className="cc-note">{isMonth(current) ? 'Flujo del mes' : 'Flujo del periodo'}</h2>
          <strong className="cc-flow__total">{money(current.flow_cents)}</strong>
          <p className="cc-note cc-only-desktop">No es utilidad: incluye anticipos</p>
          <p className="cc-note cc-only-phone">Cobrado {money(current.cash_in_cents)} menos gastado {money(current.cash_out_cents)}</p>
          <p className="cc-note">Periodo anterior: {money(previous.flow_cents)}</p>
        </div>
        <div className="cc-only-desktop"><p className="cc-note">Cobrado</p><strong className="cc-amount">{money(current.cash_in_cents)}</strong><p className="cc-note">{count(current.cash_in_count, 'cobro', 'cobros')}</p></div>
        <div className="cc-only-desktop"><p className="cc-note">Gastado</p><strong className="cc-amount">{money(current.cash_out_cents)}</strong><p className="cc-note">{count(current.cash_out_count, 'gasto', 'gastos')}</p></div>
      </section>
      <p className="cc-note cc-only-phone">El flujo no es utilidad: incluye anticipos de trabajo por hacer.</p>
    </>
  );
}

function Amounts({ summary: { receivable, payable } }: { summary: Summary }) {
  const { organization: { role } } = useMember();
  return (
    <div className="cc-stack">
      <Owes id="receivable" title="Por cobrar" owed={receivable} href="/finanzas/cobro" />
      <Owes id="payable" title="Por pagar" owed={payable} {...(permissions['payable.read'][role] && { href: '/finanzas/pagar' })} />
    </div>
  );
}

function Owes({ id, title, owed, href }: { id: string; title: string; owed: Owed; href?: string }) {
  return (
    <section className="cc-card cc-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <strong className="cc-amount">{money(owed.total_cents)}</strong>
      {owed.overdue_cents > 0 && <Alert tone="error">{money(owed.overdue_cents)} ya vencidos</Alert>}
      {owed.next_due_date && <p className="cc-note">Lo más próximo vence el {formatDay(owed.next_due_date)}.</p>}
      {href && <Link className="cc-btn cc-btn--secondary" href={href}>Ver cuentas</Link>}
    </section>
  );
}

/** The latest ones, whatever the period: also what waits to be approved. */
function Latest() {
  const [filter, setFilter] = useState<Filter>(noFilter);
  const { status, rows, reload } = useList<ListedMovement>('/api/transactions', { limit: '5', ...filter });
  return (
    <section className="cc-section" aria-labelledby="latest">
      <div className="cc-split">
        <h2 id="latest">Movimientos</h2>
        <div className="cc-row">
          <div className="cc-only-desktop"><Filters filter={filter} seesIncome onChange={setFilter} /></div>
          <Link href="/finanzas/movimientos">Ver todos</Link>
        </div>
      </div>
      {status === undefined && <LoadingList label="Cargando los movimientos" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar los movimientos" onRetry={reload} />}
      {rows?.length === 0 && (Object.values(filter).some(Boolean)
        ? <Message title="Ningún movimiento coincide" detail="Cambia los filtros." />
        : <Message title="Aún no hay movimientos" detail="Registra el primer gasto, o el cobro de un anticipo." />)}
      {rows && rows.length > 0 && <MovementList rows={rows} caption="Movimientos" />}
    </section>
  );
}
