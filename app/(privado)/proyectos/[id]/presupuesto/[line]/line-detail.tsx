'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { formatDay } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import { type Line, LineAmounts, LineBadge, money, Used } from '../line';
import { Adjust } from './adjust';
import { Items } from './items';

type Cost = { id: string; source_type: string; transaction_id: string | null; description: string | null; occurred_on: string; amount_cents: number; status: 'approved' | 'pending' };
type Detail = { project: { name: string }; line: Line; latest: Cost[] };

const icons: Record<string, IconName> = { payroll_item: 'people', reception_item: 'cart', stock_movement: 'box', equipment_event: 'machine' };
/** These costs come without a description. */
const names: Record<string, string> = { payroll_item: 'Mano de obra', equipment_event: 'Uso de equipo' };

/** An expense opens its movement; the cost of material has none. */
function CostRow({ source_type, transaction_id, description, occurred_on, amount_cents, status }: Cost) {
  const isPending = status === 'pending';
  const content = (
    <>
      <span className={`cc-list__icon cc-tone--${isPending ? 'warning' : 'neutral'}`}><Icon name={icons[source_type] ?? 'wallet'} size={24} /></span>
      <span><strong>{description ?? names[source_type] ?? 'Costo de la obra'}</strong><span className="cc-note">{formatDay(occurred_on)}{isPending && ' · por autorizar'}</span></span>
      <strong>{money(amount_cents)}</strong>
    </>
  );
  return <li>{transaction_id ? <Link href={`/finanzas/${transaction_id}`}>{content}<Icon name="chevron" /></Link> : <div className="cc-links__still">{content}</div>}</li>;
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
          <section className="cc-card cc-section" aria-label="Importes, sin IVA"><p><LineBadge status={data.line.status} /></p><Used line={data.line} /><LineAmounts line={data.line} isDetail />{data.line.id && permissions['budget.update'][organization.role] && <Button variant="secondary" onClick={() => { setIsSaved(false); setIsAdjusting(true); }}>Ajustar presupuesto</Button>}</section>
          {isAdjusting && <Adjust project={id} line={line} onClose={() => setIsAdjusting(false)} onDone={() => { setIsAdjusting(false); setIsSaved(true); reload(); }} />}
          {data.line.id && <Items project={id} line={{ id: data.line.id, name: data.line.name }} onChanged={reload} />}
          <section className="cc-card cc-list" aria-labelledby="latest">
            <h2 id="latest">Últimos gastos</h2>
            <ul className="cc-links">
              {data.latest.length === 0 && <li><div className="cc-links__still cc-note">Todavía no hay gastos en esta partida.</div></li>}
              {data.latest.map((one) => <CostRow key={one.id} {...one} />)}
            </ul>
          </section>
        </>
      )}
    </Screen>
  );
}
