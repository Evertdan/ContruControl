'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { placeOf } from '@/components/navigation/places';
import { Screen } from '@/components/navigation/screen';
import { tellUnread } from '@/components/navigation/unread';
import { Alert } from '@/components/ui/alert';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useList } from '@/components/use-list';
import { useSend } from '@/components/use-send';
import { addDays, formatDay, todayIn } from '@/core/shared/dates';

type Notice = { id: string; type: string; severity: 'critical' | 'warning' | 'info'; title: string; body: string | null; entity_type: string | null; entity_id: string | null; project_id: string | null; is_read: boolean; created_at: string };
const views = [['all', 'Todos'], ['critical', 'Críticos'], ['to_approve', 'Por autorizar']] as const;
const severities: Record<Notice['severity'], { tone: Tone; icon: IconName; label: string }> = {
  critical: { tone: 'error', icon: 'warning', label: 'Crítico' }, warning: { tone: 'warning', icon: 'warning', label: 'Advertencia' }, info: { tone: 'info', icon: 'bell', label: 'Aviso' },
};
/** What a notice is about, when its record says it; otherwise its severity draws it. */
const kinds: Record<string, IconName> = { expense: 'clock', purchase_order: 'cart', material: 'box', equipment: 'machine', quote: 'file', project: 'site', budget_category: 'site' };
const iconOf = ({ type, severity, entity_type }: Notice): IconName => (type === 'attendance' ? 'people' : (kinds[entity_type ?? ''] ?? severities[severity].icon));
const linkOf = ({ type, entity_type, entity_id, project_id }: Notice) => (type === 'attendance' ? `/personal/lista?obra=${entity_id}` : entity_type && entity_id ? placeOf(entity_type, entity_id, project_id) : undefined);

/** What the design offers to do from a notice on a desktop. It opens the same place as the notice. */
function actionOf({ type, severity, entity_type }: Notice): string | undefined {
  if (type === 'attendance') return undefined;
  if (entity_type === 'expense' || entity_type === 'purchase_order') return severity === 'info' ? undefined : 'Revisar';
  const actions: Record<string, string> = { budget_category: 'Ver obra', project: 'Ver obra', material: 'Ver inventario', equipment: 'Ver equipo', quote: 'Ver cotización' };
  return actions[entity_type ?? ''];
}

/** What each person was told, the latest first. Opening one marks it as read. */
export function Notices() {
  const [view, setView] = useState<string>('all');
  const { status, rows, first, reload, next } = useList<Notice, undefined, { unread: number }>('/api/notifications', { view });
  const { busy, problem, send } = useSend();
  const [clock] = useState(() => {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return { timezone, today: todayIn(timezone, new Date()) };
  });
  const unread = first?.unread;
  useEffect(() => { if (unread !== undefined) tellUnread(unread); }, [unread]);
  /** Until the newest on the screen: what arrives meanwhile stays unread. */
  async function readAll() {
    if (await send('POST', '/api/notifications/read', { until: rows![0]!.created_at })) reload();
  }
  /** Without waiting: the person already goes to its record. */
  const readOne = ({ id, is_read }: Notice) => { if (!is_read) void fetch(`/api/notifications/${id}/read`, { method: 'POST', keepalive: true }).catch(() => {}); };
  const days = Map.groupBy(rows ?? [], (one) => todayIn(clock.timezone, new Date(one.created_at)));
  const nameOf = (day: string) => (day === clock.today ? 'Hoy' : day === addDays(clock.today, -1) ? 'Ayer' : formatDay(day));
  const markAll = Boolean(unread) && view === 'all' && rows && rows.length > 0 && <Button variant="secondary" busy={busy} onClick={() => void readAll()}>Marcar como leídos</Button>;
  const settings = (variant: 'secondary' | 'tertiary') => <Link className={`cc-btn cc-btn--${variant}`} href="/ajustes/avisos">Configurar</Link>;
  return (
    <Screen title="Avisos" subtitle={unread === undefined ? undefined : unread === 0 ? 'Todo leído' : `${unread} sin leer`} back="/inicio" action={<>{markAll}{settings('secondary')}</>}>
      <div className="cc-only-phone">
        <div className="cc-row">{markAll}{settings('tertiary')}</div>
      </div>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <div className="cc-pills" role="group" aria-label="Avisos">
        {views.map(([value, label]) => <button key={value} type="button" className="cc-pill" aria-pressed={value === view} onClick={() => setView(value)}>{label}</button>)}
      </div>
      {status === undefined && <LoadingList label="Cargando tus avisos" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar tus avisos" onRetry={reload} />}
      {rows?.length === 0 && (view === 'all' ? <Message title="No tienes avisos" detail="Te avisamos cuando algo necesite tu atención." /> : <Message title="No hay avisos de este tipo" detail="Elige «Todos» para ver los demás." />)}
      {[...days].map(([day, notices]) => (
        <section key={day} className="cc-card cc-list" aria-label={nameOf(day)}>
          <h2>{nameOf(day)}</h2>
          <ul className="cc-links">
            {notices.map((one) => {
              const [link, action, { tone, label }] = [linkOf(one), actionOf(one), severities[one.severity]];
              const text = (
                <>
                  <span className={`cc-list__icon cc-tone--${tone}`}><Icon name={iconOf(one)} size={24} /><span className="cc-hidden">{label}</span></span>
                  <span>
                    <strong>{one.title}</strong>
                    {one.body && <span className="cc-note cc-block">{one.body}</span>}
                    {!one.is_read && <Badge tone="info" icon="bell">Sin leer</Badge>}
                  </span>
                </>
              );
              if (!link) return <li key={one.id}><div className="cc-member">{text}</div></li>;
              return (
                <li key={one.id}>
                  <Link href={link} onClick={() => readOne(one)}>{text}<Icon name="chevron" /></Link>
                  {action && <Link className="cc-btn cc-btn--secondary cc-notice-action" href={link} onClick={() => readOne(one)}>{action}</Link>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {rows && rows.length > 0 && <LoadMore {...next} />}
    </Screen>
  );
}
