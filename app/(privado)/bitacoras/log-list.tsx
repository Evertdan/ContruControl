'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Thumb } from '../inventario/photos';
import { BroughtAt } from '@/components/offline/brought-at';
import { useRecords } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList } from '@/components/use-list';
import { type LogType, logTypes, type Weather, weathers } from '@/core/daily-logs/domain/daily-log';
import { formatDay, todayIn } from '@/core/shared/dates';
import type { SavedLog } from '@/lib/offline/daily-logs';
import { ChooseDay } from './choose-day';

export type ListedLog = { id: string; type: LogType; log_date: string; weather: Weather; workers_present: number; status: 'draft' | 'closed'; activities: string[]; incidents: string[]; photos: number; photo_id?: string | null };
const write = <Link className="cc-btn cc-btn--primary cc-log-days__write" href="/bitacoras/nueva"><Icon name="add" />Escribir la de hoy</Link>;

/** The days of a project, from the latest. Inside a project, a desktop shows them as cards. */
export function LogList({ projectId, isCards }: { projectId: string; isCards?: boolean }) {
  const [day, setDay] = useState('');
  const [isChoosing, setIsChoosing] = useState(false);
  const { status, rows, first, reload, next } = useList<ListedLog, undefined, { is_today_missing: boolean }>('/api/daily-logs', { project_id: projectId, from: day, to: day });
  return (
    <>
      <div className="cc-row">
        <Button variant="secondary" onClick={() => setIsChoosing(true)}>{day ? formatDay(day) : 'Elegir fecha'}</Button>
        {day && <Button variant="tertiary" onClick={() => setDay('')}>Ver todas</Button>}
      </div>
      {first?.is_today_missing && <Alert tone="warning">Falta la bitácora de hoy.</Alert>}
      {status === undefined && <LoadingList label="Cargando las bitácoras" />}
      {status === 0 && <KeptLogs projectId={projectId} day={day} isCards={isCards} onRetry={reload} />}
      {status !== undefined && status !== 0 && !rows && <LoadProblem status={status} title="No pudimos cargar las bitácoras" onRetry={reload} />}
      {rows && <Days rows={rows} day={day} isCards={isCards} />}
      <LoadMore {...next} />
      {write}
      {isChoosing && <ChooseDay projectId={projectId} day={day} onChoose={(one) => { setDay(one); setIsChoosing(false); }} onClose={() => setIsChoosing(false)} />}
    </>
  );
}

/** Without a signal, what this phone downloaded. */
function KeptLogs({ projectId, day, isCards, onRetry }: { projectId: string; day: string; isCards: boolean | undefined; onRetry: () => void }) {
  const kept = useRecords<SavedLog>('daily_log')?.filter((one) => one.project_id === projectId && (!day || one.log_date === day));
  if (!kept?.length) return <LoadProblem status={0} title="No pudimos cargar las bitácoras" onRetry={onRetry} />;
  const wordsOf = ({ entries }: SavedLog, kind: string) => entries.filter((one) => one.kind === kind).map(({ description }) => description);
  const rows = kept.sort((one, other) => other.log_date.localeCompare(one.log_date)).map((one): ListedLog => ({ ...one, activities: wordsOf(one, 'activity'), incidents: wordsOf(one, 'incident'), photos: one.photos?.length ?? 0 }));
  return <><Alert tone="info">Sin conexión. Son las bitácoras que guardó este dispositivo.</Alert><BroughtAt /><Days rows={rows} day={day} isCards={isCards} isKept /></>;
}

const hrefOf = (one: ListedLog, isKept?: boolean) => (isKept && one.status === 'draft' ? `/bitacoras/nueva?id=${one.id}` : `/bitacoras/${one.id}`);
const whatOf = (one: ListedLog) => [...one.activities, ...one.incidents].map((words) => words.replace(/\.$/, '')).join('. ');
/** What happened, how many were there and how many photos it has, in one line. */
function summaryOf(one: ListedLog) {
  const counts = [one.workers_present > 0 && (one.workers_present === 1 ? '1 persona' : `${one.workers_present} personas`), one.photos > 0 && (one.photos === 1 ? '1 foto' : `${one.photos} fotos`)].filter(Boolean).join(', ');
  return [whatOf(one), counts].filter(Boolean).map((words) => `${words}.`).join(' ');
}
const StatusOf = ({ status }: Pick<ListedLog, 'status'>) => (status === 'closed' ? <Badge tone="neutral" icon="shield">Cerrada</Badge> : <Badge tone="warning" icon="clock">Abierta</Badge>);

type DaysProps = { rows: ListedLog[]; day: string; isCards: boolean | undefined; isKept?: boolean };
/** A phone has a short row for each day; a desktop, a table, or cards with a photo. */
function Days({ rows, day, isCards, isKept }: DaysProps) {
  const [year] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()).slice(0, 4));
  if (rows.length === 0) return day ? <Message title="No hay bitácora de ese día" detail="Elige otra fecha o mira todas." /> : <Message title="Esta obra aún no tiene bitácoras" detail="Escribe la primera con lo que se hizo hoy." />;
  const titleOf = (one: ListedLog, date: string) => [date, weathers[one.weather], one.type !== 'daily' && logTypes[one.type]].filter(Boolean).join(' · ');
  return (
    <>
      <div className="cc-only-phone">
        <ul className="cc-links cc-log-days">
          {rows.map((one) => (
            <li key={one.id}>
              <Link href={hrefOf(one, isKept)}>
                <Icon name="tasks" />
                <span><strong>{titleOf(one, one.log_date.startsWith(year) ? formatDay(one.log_date).slice(0, -5) : formatDay(one.log_date))}</strong><span className="cc-note">{summaryOf(one)}</span><StatusOf status={one.status} /></span>
                <Icon name="chevron" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <div className="cc-only-desktop">
        {isCards ? rows.map((one) => (
          <article key={one.id} className="cc-card cc-log-day">
            <Thumb photo={one.photo_id} icon="tasks" />
            <div className="cc-stack">
              <div><h2>{titleOf(one, formatDay(one.log_date))}</h2><p className="cc-note">{whatOf(one) && `${whatOf(one)}.`}</p></div>
              {one.status === 'draft' && <div><StatusOf status={one.status} /></div>}
              <p><Link href={hrefOf(one, isKept)} aria-label={`Ver bitácora del ${formatDay(one.log_date)}`}>Ver bitácora</Link></p>
            </div>
          </article>
        )) : (
          <section className="cc-card">
            <DataTable
              caption="Días" rows={rows} rowKey={(one) => one.id} empty={null}
              columns={[
                { key: 'date', header: 'Fecha', cell: (one) => <><Link href={hrefOf(one, isKept)}>{formatDay(one.log_date)}</Link>{one.type !== 'daily' && <span className="cc-note cc-block">{logTypes[one.type]}</span>}</> },
                { key: 'weather', header: 'Clima', cell: (one) => weathers[one.weather] },
                { key: 'what', header: 'Actividades', cell: (one) => [...one.activities, ...one.incidents].join('. ') || '–' },
                { key: 'people', header: 'En obra', numeric: true, cell: (one) => one.workers_present },
                { key: 'photos', header: 'Fotos', numeric: true, cell: (one) => one.photos },
                { key: 'status', header: 'Estado', cell: (one) => <StatusOf status={one.status} /> },
              ]}
            />
          </section>
        )}
      </div>
    </>
  );
}
