import Link from 'next/link';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { formatMxn } from '@/core/shared/money';
import type { Home } from './use-dashboard';

/** The three with the latest activity. */
export function ActiveProjects({ projects: { count, latest } }: { projects: Home['projects'] }) {
  return (
    <section className="cc-card cc-section" aria-labelledby="projects">
      <div className="cc-split"><h2 id="projects">Obras activas</h2>{count > 0 && <Link href="/proyectos">{count > latest.length ? `Ver las ${count}` : 'Ver obras'}</Link>}</div>
      {latest.length === 0 && <p>No hay obras activas.</p>}
      <ul className="cc-stack cc-divided">
        {latest.map(({ id, name, client_name, money }) => (
          <li key={id}>
            <div className="cc-split">
              <div><Link href={`/proyectos/${id}`}><strong>{name}</strong></Link><span className="cc-note cc-block">{client_name}</span></div>
              {money && (money.is_out_of_step ? <Badge tone="warning" icon="warning">Desfasada</Badge> : <Badge tone="success" icon="check">En orden</Badge>)}
            </div>
            {money && (
              <>
                <Progress label="Ejecutado" tone="done" value={money.physical_progress} />
                <Progress label="Cobrado" tone="collected" value={money.financial_progress} />
                <p className="cc-note">Utilidad estimada: {money.estimated_profit_cents === null ? 'Sin presupuesto' : formatMxn(BigInt(money.estimated_profit_cents))}</p>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
