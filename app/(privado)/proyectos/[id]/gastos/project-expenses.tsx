'use client';
import Link from 'next/link';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useList } from '@/components/use-list';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';
import { type ListedMovement, MovementList } from '../../../finanzas/movement-list';
import { money, pathOf, type Report } from '../presupuesto/line';
import { ProjectTabs } from '../project-tabs';

/** What a project has cost, by line, and its latest expenses. Who does not see costs only finds what they captured. */
export function ProjectExpenses({ id }: { id: string }) {
  const { organization: { role } } = useMember();
  const project = useLoad<{ name: string; status: string }>(`/api/projects/${id}`).data;
  const seesCosts = Boolean(permissions['project.read_costs'][role]);
  // Its expenses are captured while it is not cancelled: a bill may arrive after it ends.
  const canCreate = Boolean(permissions['expense.create'][role]) && project !== undefined && project.status !== 'cancelled';
  const add = canCreate && <Link className="cc-btn cc-btn--primary" href={`/finanzas/gasto?obra=${id}`}><Icon name="add" />Registrar gasto</Link>;
  return (
    <Screen title={project?.name ?? 'Obra'} subtitle="Gastos" back={`/proyectos/${id}`} needs="expense.read" action={add}>
      <ProjectTabs id={id} />
      {seesCosts ? <WithCosts id={id} /> : <Latest id={id} />}
      <div className="cc-only-phone">{add}</div>
    </Screen>
  );
}

function WithCosts({ id }: { id: string }) {
  const { status, data, reload } = useLoad<Report>(`/api/projects/${id}/budget-report`);
  const pending = useLoad<{ pending_expenses: { count: number; total_cents: number } }>(`/api/projects/${id}/summary`).data?.pending_expenses;
  const spent = data?.lines.filter(({ spent_cents }) => spent_cents !== 0) ?? [];
  const names = new Map(data?.lines.map((one) => [one.id, one.name]));
  return (
    <>
      {status === undefined && !data && <LoadingList label="Cargando lo ejercido" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar lo ejercido" onRetry={reload} />}
      {data && (
        <section className="cc-card cc-section" aria-labelledby="spent">
          <h2 id="spent">Ejercido, sin IVA</h2>
          <dl className="cc-facts">
            {spent.map((one) => <div key={one.id ?? 'none'}><dt><Link href={pathOf(id, one)}>{one.name}</Link></dt><dd>{money(one.spent_cents)}</dd></div>)}
            <div className="cc-facts__total"><dt>Ejercido</dt><dd>{money(data.totals.spent_cents)}</dd></div>
          </dl>
          <p className="cc-note">{data.totals.budget_cents > 0 ? `De ${money(data.totals.budget_cents)} presupuestados.` : 'Esta obra no tiene presupuesto.'}</p>
          {pending && pending.count > 0 && <p>Por autorizar: <strong>{money(pending.total_cents)}</strong>, con IVA, en {pending.count === 1 ? '1 gasto' : `${pending.count} gastos`}. Todavía no se suma.</p>}
        </section>
      )}
      <Latest id={id} place={{ header: 'Partida', of: ({ budget_category_id }) => names.get(budget_category_id) ?? 'Sin partida' }} />
    </>
  );
}

function Latest({ id, place }: { id: string; place?: { header: string; of: (row: ListedMovement) => string } }) {
  const { status, rows, reload, next } = useList<ListedMovement>('/api/transactions', { project_id: id, type: 'expense' });
  return (
    <section className="cc-section" aria-labelledby="latest">
      <h2 id="latest">Últimos gastos, con IVA</h2>
      {status === undefined && <LoadingList label="Cargando los gastos" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar los gastos" onRetry={reload} />}
      {rows?.length === 0 && <Message title="Aún no hay gastos en esta obra" detail="Aquí aparecen los que registres." />}
      {rows && rows.length > 0 && <MovementList rows={rows} caption="Gastos de la obra" {...(place && { place })} />}
      <LoadMore {...next} />
    </section>
  );
}
