'use client';
import { useToday } from '@/components/navigation/today';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BroughtAt } from '@/components/offline/brought-at';
import { useOffline, useOwnExpenses, useRecords } from '@/components/offline/sync';
import { Badge, type Tone } from '@/components/ui/badge';
import { Icon, type IconName } from '@/components/ui/icon';
import { LoadingList, Message } from '@/components/ui/states';
import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import { readExpected } from '@/lib/offline/receptions';
import { readSiteDay, type SiteDay } from '@/lib/offline/site-day';
import { expenseStates } from '../finanzas/own-expenses';

type Project = { id: string; name: string; status: string };
type Order = { id: string; folio: string | null; status: string; project_id: string | null; required_date: string | null };

/** The day of the work, from the phone: it is the same with and without a signal, and has no amounts but what this person spent. */
export function SiteDays() {
  const { isUnavailable } = useOffline();
  const projects = useRecords<Project>('project')?.filter(({ status }) => status === 'active');
  const today = useToday();
  if (isUnavailable) return <Message error title="Este navegador no puede guardar tus capturas" detail="Actualízalo, o sal del modo privado, e intenta de nuevo." />;
  if (!projects) return <LoadingList label="Preparando el día" />;
  return (
    <>
      <BroughtAt onlyWithoutSignal />
      {projects.length === 0 && <Message title="No tienes obras activas" detail="Cuando te asignen una, aquí verás su día." />}
      {projects.map((one) => <ProjectDay key={one.id} project={one} today={today} />)}
      <LatestExpenses />
    </>
  );
}

function ProjectDay({ project: { id, name }, today }: { project: Project; today: string }) {
  const { store, state } = useOffline();
  const orders = useRecords<Order>('purchase_order')?.filter((one) => one.project_id === id && ['approved', 'partial'].includes(one.status));
  const [day, setDay] = useState<SiteDay>();
  useEffect(() => {
    let isCurrent = true;
    if (store) readSiteDay(store, { projectId: id, date: today }).then((one) => { if (isCurrent) setDay(one); }, () => {});
    return () => { isCurrent = false; };
  }, [store, state, id, today]);
  if (!day) return <LoadingList label={`Preparando el día de ${name}`} />;
  const { crew: { expected, present, absent, on_holiday, isWaiting }, log } = day;
  const list = `/personal/lista?obra=${id}`;
  const left = absent ? expected - present - absent.length - on_holiday : 0; // a list can be saved before it is finished
  const missing = absent && ([
    absent.length > 0 && `${absent.length} ${absent.length === 1 ? 'falta' : 'faltan'}: ${absent.join(', ')}`,
    on_holiday > 0 && `${on_holiday} de festivo`,
    left > 0 && `${left} sin registrar`,
  ].filter(Boolean).join('. ') || 'Nadie falta');
  return (
    <section aria-label={`Hoy en ${name}`} className="cc-section">
      <div className="cc-flow">
        <h2>Hoy en {name}</h2>
        <strong className="cc-flow__total">{absent ? `${present} de ${expected} en obra` : expected === 0 ? 'Sin personal asignado' : 'Falta pasar lista'}</strong>
        <p>{missing ?? (expected === 0 ? 'Pide a tu gerente que asigne a los trabajadores.' : `${expected} ${expected === 1 ? 'persona' : 'personas'} en la obra`)}</p>
        {expected > 0 && <Link className="cc-btn cc-btn--primary" href={list}>{absent ? 'Revisar lista' : 'Pasar lista'}</Link>}
      </div>
      <div className="cc-card cc-list">
        <h3>Pendientes de hoy</h3>
        <ul className="cc-links">
          {expected > 0 && <Task icon="people" title="Lista del día" href={list} isDone={Boolean(absent)} detail={!absent ? 'Marca quién trabajó hoy' : isWaiting ? 'Guardada, falta subirla' : 'Guardada'} />}
          <Task
            icon="tasks" title="Bitácora de hoy" isDone={log?.status === 'closed'} href={log?.status === 'closed' ? `/bitacoras/${log.id}` : `/bitacoras/nueva?obra=${id}`}
            detail={!log ? 'Captura clima, actividades y fotos' : log.status === 'closed' ? 'Cerrada' : log.isWaiting ? 'Empezada, falta subirla' : 'Empezada, falta cerrarla'}
          />
          {orders?.map((one) => <Delivery key={one.id} order={one} />)}
        </ul>
      </div>
    </section>
  );
}

/** Not the ones that already arrived complete and only wait to be sent. */
function Delivery({ order: { id, folio, required_date } }: { order: Order }) {
  const { store, state } = useOffline();
  const [isDue, setIsDue] = useState(false);
  useEffect(() => {
    let isCurrent = true;
    if (store) readExpected(store, id).then((one) => { if (isCurrent) setIsDue(Boolean(one?.items.some(({ pending_quantity }) => pending_quantity !== '0'))); }, () => {});
    return () => { isCurrent = false; };
  }, [store, state, id]);
  if (!isDue) return null;
  return <Task icon="truck" tone="info" title="Entrega por recibir" href={`/pedidos/recibir?id=${id}`} detail={[folio, required_date && formatDay(required_date)].filter(Boolean).join(' · ')} />;
}

type TaskProps = { icon: IconName; title: string; detail: string; href: string; isDone?: boolean; tone?: Tone };
function Task({ icon, title, detail, href, isDone = false, tone = isDone ? 'success' : 'warning' }: TaskProps) {
  return (
    <li>
      <Link href={href}>
        <span className={`cc-list__icon cc-tone--${tone}`}><Icon name={icon} size={24} /></span>
        <span><strong>{title}</strong><span className="cc-note cc-block">{detail}</span></span>
        {isDone ? <Badge tone="success" icon="check">Hecha</Badge> : <Icon name="chevron" />}
      </Link>
    </li>
  );
}

function LatestExpenses() {
  const latest = useOwnExpenses()?.slice(0, 3);
  if (!latest) return null;
  return (
    <section className="cc-card cc-list" aria-labelledby="spent">
      <div className="cc-split cc-list__head"><h2 id="spent">Mis gastos</h2><Link href="/finanzas">Ver todos</Link></div>
      {latest.length === 0 && <p className="cc-list__empty">Aún no registras gastos.</p>}
      <ul>
        {latest.map((one) => (
          <li key={one.id}>
            <span className="cc-list__icon cc-tone--neutral"><Icon name="wallet" size={24} /></span>
            <div className="cc-grow"><strong>{one.description}</strong><span className="cc-note cc-block">{formatDay(one.occurred_on)} · {expenseStates[one.status].label.toLowerCase()}</span></div>
            <strong>{formatMxn(BigInt(one.total_cents))}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}
