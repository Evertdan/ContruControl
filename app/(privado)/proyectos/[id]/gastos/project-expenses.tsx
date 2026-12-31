'use client';
import Link from 'next/link';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Icon, type IconName } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList } from '@/components/use-list';
import { useLoad } from '@/components/use-load';
import { formatDay } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import type { ListedMovement } from '../../../finanzas/movement-list';
import { MovementBadge } from '../../../finanzas/movement-status';
import { money, pathOf, type Report } from '../presupuesto/line';
import { ProjectTabs } from '../project-tabs';
import { useIsDesktop, useProjectHeader } from '../use-project-header';

/** What a project has cost and its latest expenses. Who does not see costs only finds what they captured. */
export function ProjectExpenses({ id }: { id: string }) {
  const { organization: { role } } = useMember();
  const { name, status, subtitle, changeStatus, change } = useProjectHeader(id);
  const seesCosts = Boolean(permissions['project.read_costs'][role]);
  // Its expenses are captured while it is not cancelled: a bill may arrive after it ends.
  const canCreate = Boolean(permissions['expense.create'][role]) && status !== undefined && status !== 'cancelled';
  const add = canCreate && <Link className="cc-btn cc-btn--primary" href={`/finanzas/gasto?obra=${id}`}><Icon name="add" />Registrar gasto</Link>;
  return (
    <Screen title={name ?? 'Obra'} subtitle={subtitle} back={`/proyectos/${id}`} needs="expense.read" action={<>{changeStatus}{add}</>}>
      <ProjectTabs id={id} />
      {change}
      {seesCosts ? <WithCosts id={id} /> : <Latest id={id} />}
      <div className="cc-only-phone">{add}</div>
    </Screen>
  );
}

type Summary = { pending_expenses: { count: number; total_cents: number }; spent_by_category?: { category: string; amount_cents: number }[] };

function WithCosts({ id }: { id: string }) {
  const { status, data, reload } = useLoad<Report>(`/api/projects/${id}/budget-report`);
  const summary = useLoad<Summary>(`/api/projects/${id}/summary`).data;
  const isDesktop = useIsDesktop();
  const names = new Map(data?.lines.map((one) => [one.id, one.name]));
  const { spent_cents: total = 0, budget_cents = 0 } = data?.totals ?? {};
  const lines = data?.lines.filter(({ spent_cents }) => spent_cents !== 0) ?? [];
  const pending = summary?.pending_expenses;
  const of = (wanted: string) => summary?.spent_by_category?.find(({ category }) => category === wanted)?.amount_cents ?? 0;
  const [materials, labor] = [of('materials'), of('labor')];
  const planned = budget_cents > 0 ? `De ${money(budget_cents)} presupuestados` : 'Esta obra no tiene presupuesto';
  const vat = 'Suma solo el IVA que no se recupera.';
  const expenses = pending && (pending.count === 1 ? '1 gasto' : `${pending.count} gastos`);
  return (
    <>
      {status === undefined && !data && <LoadingList label="Cargando lo ejercido" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar lo ejercido" onRetry={reload} />}
      {data && (
        <section className="cc-card cc-section" aria-label="Ejercido">
          {isDesktop ? (
            <dl className="cc-facts cc-owed">
              <div><dt>Ejercido</dt><dd>{money(total)}<small className="cc-note cc-block">{planned}. {vat}</small></dd></div>
              {pending && <div><dt>Por autorizar</dt><dd>{money(pending.total_cents)}<small className="cc-note cc-block">{expenses}, con IVA</small></dd></div>}
            </dl>
          ) : (
            <>
              <dl className="cc-facts">
                {summary?.spent_by_category && [['Materiales', materials], ['Mano de obra', labor], ['Equipo y otros', total - materials - labor]].map(([label, cents]) => <div key={label}><dt>{label}</dt><dd>{money(cents as number)}</dd></div>)}
                <div className="cc-facts__total"><dt>Ejercido</dt><dd>{money(total)}</dd></div>
              </dl>
              <p className="cc-note">{planned}. {vat}</p>
              {pending && pending.count > 0 && <p>Por autorizar: <strong>{money(pending.total_cents)}</strong>, con IVA, en {expenses}. Todavía no se suma.</p>}
            </>
          )}
          {lines.length > 0 && (
            <details className="cc-by-line">
              <summary>Por partida</summary>
              <dl className="cc-facts">{lines.map((one) => <div key={one.id ?? 'none'}><dt><Link href={pathOf(id, one)}>{one.name}</Link></dt><dd>{money(one.spent_cents)}</dd></div>)}</dl>
            </details>
          )}
        </section>
      )}
      <Latest id={id} place={(row) => names.get(row.budget_category_id) ?? 'Sin partida'} />
    </>
  );
}

const icons: Record<string, IconName> = { payroll: 'people', salary_advance: 'people', equipment_event: 'machine' };

function Latest({ id, place }: { id: string; place?: (row: ListedMovement) => string }) {
  const { status, rows, reload, next } = useList<ListedMovement>('/api/transactions', { project_id: id, type: 'expense' });
  const isDesktop = useIsDesktop();
  const hasRows = Boolean(rows && rows.length > 0);
  return (
    <>
      <section className={hasRows ? `cc-card ${isDesktop ? 'cc-work cc-work-table' : 'cc-list'}` : 'cc-section'} aria-labelledby="latest">
        <div className="cc-split"><h2 id="latest">{isDesktop ? 'Gastos recientes, con IVA' : 'Últimos gastos, con IVA'}</h2></div>
        {status === undefined && <LoadingList label="Cargando los gastos" />}
        {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar los gastos" onRetry={reload} />}
        {rows?.length === 0 && <Message title="Aún no hay gastos en esta obra" detail="Aquí aparecen los que registres." />}
        {hasRows && (isDesktop ? (
          <DataTable
            caption="Gastos de la obra" rows={rows!} rowKey={(one) => one.id} empty={null}
            columns={[
              { key: 'day', header: 'Fecha', cell: (one) => formatDay(one.occurred_on) },
              { key: 'what', header: 'Concepto', cell: (one) => <Link href={`/finanzas/${one.id}`}>{one.description}</Link> },
              ...(place ? [{ key: 'place', header: 'Partida', cell: place }] : []),
              { key: 'amount', header: 'Importe', numeric: true, cell: (one) => money(one.total_cents) },
              { key: 'status', header: 'Estado', cell: (one) => <MovementBadge {...one} /> },
            ]}
          />
        ) : (
          <ul className="cc-links">
            {rows!.map((one) => (
              <li key={one.id}>
                <Link href={`/finanzas/${one.id}`}>
                  <span className={`cc-list__icon cc-tone--${one.status === 'pending' ? 'warning' : 'neutral'}`}><Icon name={one.status === 'pending' ? 'clock' : (icons[one.source_type] ?? 'wallet')} size={24} /></span>
                  <span>
                    <strong>{one.description}</strong>
                    <span className="cc-note">{[place?.(one), formatDay(one.occurred_on)].filter(Boolean).join(' · ')}</span>
                    {one.status !== 'approved' && <span><MovementBadge {...one} /></span>}
                  </span>
                  <strong>{money(one.total_cents)}</strong>
                  <Icon name="chevron" />
                </Link>
              </li>
            ))}
          </ul>
        ))}
      </section>
      <LoadMore {...next} />
    </>
  );
}
