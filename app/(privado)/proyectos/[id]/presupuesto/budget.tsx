'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';
import { ImportConcepts } from '@/components/import-concepts';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ProjectTabs } from '../project-tabs';
import { ItemForm } from './item-form';
import { type Amounts, type Line, LineAmounts, LineBadge, money, pathOf, type Report, Used } from './line';

/** The budget of a project against what was spent and ordered, by line and without VAT. */
export function Budget({ id }: { id: string }) {
  const { organization } = useMember();
  const [open, setOpen] = useState<'item' | 'import'>();
  const [notice, setNotice] = useState<string>();
  const lines = (data: Report) => data.lines.flatMap((one) => (one.id ? [{ id: one.id, name: one.name }] : []));
  function done(text: string) {
    setOpen(undefined);
    setNotice(text);
    reload();
  }
  const { status, data, reload } = useLoad<Report>(`/api/projects/${id}/budget-report`);
  const amount = (key: keyof Amounts, header: string) => ({ key, header, numeric: true, total: money(data?.totals[key] ?? 0), cell: (one: Line) => <span className={one[key] < 0 ? 'cc-negative' : undefined}>{money(one[key])}</span> });
  // «Sin partida» is always there, also when nothing was planned or spent.
  const isEmpty = data?.lines.every((one) => one.id === null && one.spent_cents === 0 && one.committed_cents === 0);
  return (
    <Screen title={data?.project.name ?? 'Obra'} subtitle="Presupuesto, sin IVA" back={`/proyectos/${id}`} needs="project.read_costs">
      <ProjectTabs id={id} />
      {status === undefined && <LoadingList label="Cargando el presupuesto" />}
      {status === 404 && <Message title="No encontramos esta obra" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !data && <LoadProblem status={status} title="No pudimos cargar el presupuesto" onRetry={reload} />}
      {data && permissions['budget.update'][organization.role] && <div className="cc-row"><Link className="cc-btn cc-btn--secondary" href={`/proyectos/${id}/presupuesto/editar`}>Editar presupuesto</Link><Button variant="secondary" onClick={() => setOpen('import')}>Importar Excel</Button>{lines(data).length > 0 && <Button variant="secondary" onClick={() => setOpen('item')}>Agregar concepto</Button>}</div>}
      {notice && <Alert tone="success">{notice}</Alert>}
      {data && open === 'item' && <ItemForm project={id} lines={lines(data)} onClose={() => setOpen(undefined)} onDone={done} />}
      {open === 'import' && <ImportConcepts url={`/api/projects/${id}/budget-items/import`} title="Importar presupuesto" columns="partida, concepto, unidad, cantidad, costo y precio" template="/plantillas/presupuesto.csv" onClose={() => { setOpen(undefined); reload(); }} onDone={done} />}
      {data && isEmpty && <Message title="Esta obra no tiene presupuesto" detail="Sin él no podemos comparar lo que gastas." />}
      {data && !isEmpty && (
        <>
          <section className="cc-card cc-only-phone" aria-label="Total">
            <dl className="cc-facts">
              <div><dt>Presupuesto</dt><dd>{money(data.totals.budget_cents)}</dd></div>
              <div><dt>Usado</dt><dd>{money(data.totals.spent_cents + data.totals.committed_cents)}</dd></div>
              <div className="cc-facts__total"><dt>Disponible</dt><dd className={data.totals.available_cents < 0 ? 'cc-negative' : undefined}>{money(data.totals.available_cents)}</dd></div>
            </dl>
          </section>
          <ul className="cc-stack cc-only-phone" aria-label="Partidas">
            {data.lines.map((one) => (
              <li key={one.id ?? 'none'} className="cc-card">
                <div className="cc-split"><h2><Link className="cc-card__link" href={pathOf(id, one)}>{one.name}</Link></h2><LineBadge status={one.status} /></div>
                <Used line={one} />
                <LineAmounts line={one} />
              </li>
            ))}
          </ul>
          <section className="cc-card cc-only-desktop">
            <DataTable
              caption="Presupuesto por partida" rows={data.lines} rowKey={(one) => one.id ?? 'none'} empty={null}
              columns={[
                { key: 'name', header: 'Partida', total: 'Total', cell: (one) => <Link href={pathOf(id, one)}>{one.name}</Link> },
                amount('budget_cents', 'Presupuestado'), amount('spent_cents', 'Ejercido'), amount('committed_cents', 'Comprometido'), amount('available_cents', 'Disponible'),
                { key: 'status', header: 'Estado', cell: (one) => <LineBadge status={one.status} /> },
              ]}
            />
          </section>
        </>
      )}
    </Screen>
  );
}
