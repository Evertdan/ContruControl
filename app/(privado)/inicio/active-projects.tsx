import Link from 'next/link';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { DataTable } from '@/components/ui/table';
import { profitLeavesOut } from '@/core/shared/legends';
import { formatMxn } from '@/core/shared/money';
import type { ActiveProject as Project, Home } from './use-dashboard';

const state = (isOutOfStep: boolean) => (isOutOfStep ? <Badge tone="warning" icon="warning">Desfasada</Badge> : <Badge tone="success" icon="check">En orden</Badge>);
const profit = (cents: number | null) => (cents === null ? 'Sin presupuesto' : formatMxn(BigInt(cents)));

/** The three with the latest activity: cards on a phone, a table on a desktop. */
export function ActiveProjects({ projects: { count, latest }, isDesktop }: { projects: Home['projects']; isDesktop: boolean }) {
  const heading = <div className="cc-split"><h2 id="projects">Obras activas</h2>{count > 0 && <Link href="/proyectos">{count > latest.length ? `Ver las ${count}` : 'Ver obras'}</Link>}</div>;
  // Without the amounts, the columns that would be empty are left out.
  const hasMoney = latest.some(({ money }) => money);
  const note = latest.some(({ money }) => money && money.estimated_profit_cents !== null) && <p className="cc-note">{profitLeavesOut}</p>;
  if (isDesktop) {
    return (
      <section className="cc-card cc-work cc-work-table cc-home__table" aria-labelledby="projects">
        {heading}
        <DataTable
          caption="Obras activas" rows={latest} rowKey={(one) => one.id} empty={<p className="cc-note">No hay obras activas.</p>}
          columns={[
            { key: 'name', header: 'Obra', cell: ({ id, name }) => <Link href={`/proyectos/${id}`}><strong>{name}</strong></Link> },
            ...(hasMoney ? [
              { key: 'done', header: 'Ejecutado', cell: ({ money }: Project) => money && <Progress label="Ejecutado" tone="done" isLabelHidden value={money.physical_progress} /> },
              { key: 'paid', header: 'Cobrado', cell: ({ money }: Project) => money && <Progress label="Cobrado" tone="done" isLabelHidden value={money.financial_progress} /> },
              { key: 'profit', header: 'Utilidad est.', numeric: true, cell: ({ money }: Project) => money && profit(money.estimated_profit_cents) },
              { key: 'state', header: 'Estado', cell: ({ money }: Project) => money && state(money.is_out_of_step) },
            ] : []),
          ]}
        />
        {note}
      </section>
    );
  }
  return (
    <section className="cc-card cc-section" aria-labelledby="projects">
      {heading}
      {latest.length === 0 && <p>No hay obras activas.</p>}
      <ul className="cc-stack cc-divided">
        {latest.map(({ id, name, client_name, money }) => (
          <li key={id}>
            <div className="cc-split">
              <div><Link href={`/proyectos/${id}`}><strong>{name}</strong></Link><span className="cc-note cc-block">{client_name}</span></div>
              {money && state(money.is_out_of_step)}
            </div>
            {money && (
              <>
                <Progress label="Ejecutado" tone="done" value={money.physical_progress} />
                <Progress label="Cobrado" tone="collected" value={money.financial_progress} />
                <p className="cc-note">Utilidad estimada: {profit(money.estimated_profit_cents)}</p>
              </>
            )}
          </li>
        ))}
      </ul>
      {note}
    </section>
  );
}
