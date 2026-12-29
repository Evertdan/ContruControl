'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { formatDay } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import { type Line, LineAmounts, LineBadge, money, Used } from '../line';
import { Adjust } from './adjust';
import { Items } from './items';

type Cost = { id: string; source_type: string; description: string | null; occurred_on: string; amount_cents: number; status: 'approved' | 'pending' };
type Detail = { project: { name: string }; line: Line; latest: Cost[] };

/** A pending expense comes with its own id; a spent one comes with the id of its cost, which opens nothing. */
function nameOf({ id, source_type, status, description }: Cost) {
  const name = description ?? 'Costo de la obra';
  return source_type === 'transaction' && status === 'pending' ? <Link href={`/finanzas/${id}`}>{name}</Link> : name;
}

export function LineDetail({ id, line }: { id: string; line: string }) {
  const { organization } = useMember();
  const [isAdjusting, setIsAdjusting] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const { status, data, reload } = useLoad<Detail>(`/api/projects/${id}/budget-report?line=${encodeURIComponent(line)}`);
  return (
    <Screen title={data?.line.name ?? 'Partida'} subtitle={data?.project.name} back={`/proyectos/${id}/presupuesto`} needs="project.read_costs">
      {status === undefined && <LoadingList label="Cargando la partida" />}
      {(status === 404 || status === 422) && <Message title="No encontramos esta partida" detail="Vuelve al presupuesto para elegir otra." />}
      {status !== undefined && status !== 404 && status !== 422 && !data && <LoadProblem status={status} title="No pudimos cargar la partida" onRetry={reload} />}
      {data && (
        <>
          {isSaved && <Alert tone="success">Guardamos el nuevo presupuesto.</Alert>}
          {data.line.status === 'over' && <Alert tone="error">Excede su presupuesto por {money(-data.line.available_cents)}.</Alert>}
          <section className="cc-card cc-section" aria-label="Importes, sin IVA"><p><LineBadge status={data.line.status} /></p><Used line={data.line} /><LineAmounts line={data.line} />{data.line.id && permissions['budget.update'][organization.role] && <Button variant="secondary" onClick={() => { setIsSaved(false); setIsAdjusting(true); }}>Ajustar presupuesto</Button>}</section>
          {isAdjusting && <Adjust project={id} line={line} onClose={() => setIsAdjusting(false)} onDone={() => { setIsAdjusting(false); setIsSaved(true); reload(); }} />}
          {data.line.id && <Items project={id} line={{ id: data.line.id, name: data.line.name }} onChanged={reload} />}
          <section className="cc-card cc-section" aria-labelledby="latest">
            <h2 id="latest">Últimos gastos</h2>
            {data.latest.length === 0 && <p className="cc-note">Todavía no hay gastos en esta partida.</p>}
            <dl className="cc-facts">{data.latest.map((one) => <div key={one.id}><dt>{nameOf(one)}<span className="cc-note cc-block">{formatDay(one.occurred_on)}{one.status === 'pending' && ' · por autorizar'}</span></dt><dd>{money(one.amount_cents)}</dd></div>)}</dl>
          </section>
        </>
      )}
    </Screen>
  );
}
