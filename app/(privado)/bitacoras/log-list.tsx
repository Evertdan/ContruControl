'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useRecords } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList } from '@/components/use-list';
import { type LogType, logTypes, type Weather, weathers } from '@/core/daily-logs/domain/daily-log';
import { formatDay } from '@/core/shared/dates';
import type { SavedLog } from '@/lib/offline/daily-logs';
import { ChooseDay } from './choose-day';

export type ListedLog = { id: string; type: LogType; log_date: string; weather: Weather; workers_present: number; status: 'draft' | 'closed'; activities: string[]; incidents: string[]; photos: number };
const write = <Link className="cc-btn cc-btn--primary" href="/bitacoras/nueva">Escribir la de hoy</Link>;

/** The days of a project, from the latest. */
export function LogList({ projectId }: { projectId: string }) {
  const [day, setDay] = useState('');
  const [isChoosing, setIsChoosing] = useState(false);
  const { status, rows, first, reload, next } = useList<ListedLog, undefined, { is_today_missing: boolean }>('/api/daily-logs', { project_id: projectId, from: day, to: day });
  return (
    <>
      <div className="cc-row">
        <Button variant="secondary" onClick={() => setIsChoosing(true)}>{day ? formatDay(day) : 'Elegir fecha'}</Button>
        {day && <Button variant="tertiary" onClick={() => setDay('')}>Ver todas</Button>}
        {!first?.is_today_missing && write}
      </div>
      {first?.is_today_missing && <Alert tone="warning" action={write}>Falta la bitácora de hoy.</Alert>}
      {status === undefined && <LoadingList label="Cargando las bitácoras" />}
      {status === 0 && <KeptLogs projectId={projectId} day={day} onRetry={reload} />}
      {status !== undefined && status !== 0 && !rows && <LoadProblem status={status} title="No pudimos cargar las bitácoras" onRetry={reload} />}
      {rows && <Table rows={rows} day={day} />}
      <LoadMore {...next} />
      {isChoosing && <ChooseDay projectId={projectId} day={day} onChoose={(one) => { setDay(one); setIsChoosing(false); }} onClose={() => setIsChoosing(false)} />}
    </>
  );
}

/** Without a signal, what this phone downloaded. */
function KeptLogs({ projectId, day, onRetry }: { projectId: string; day: string; onRetry: () => void }) {
  const kept = useRecords<SavedLog>('daily_log')?.filter((one) => one.project_id === projectId && (!day || one.log_date === day));
  if (!kept?.length) return <LoadProblem status={0} title="No pudimos cargar las bitácoras" onRetry={onRetry} />;
  const wordsOf = ({ entries }: SavedLog, kind: string) => entries.filter((one) => one.kind === kind).map(({ description }) => description);
  const rows = kept.sort((one, other) => other.log_date.localeCompare(one.log_date)).map((one): ListedLog => ({ ...one, activities: wordsOf(one, 'activity'), incidents: wordsOf(one, 'incident'), photos: one.photos?.length ?? 0 }));
  return <><Alert tone="info">Sin conexión. Son las bitácoras que guardó este dispositivo.</Alert><Table rows={rows} day={day} isKept /></>;
}

function Table({ rows, day, isKept }: { rows: ListedLog[]; day: string; isKept?: boolean }) {
  if (rows.length === 0) return day ? <Message title="No hay bitácora de ese día" detail="Elige otra fecha o mira todas." /> : <Message title="Esta obra aún no tiene bitácoras" detail="Escribe la primera con lo que se hizo hoy." />;
  return (
    <section className="cc-card">
      <DataTable
        caption="Días" rows={rows} rowKey={(one) => one.id} empty={null}
        columns={[
          { key: 'date', header: 'Fecha', cell: (one) => <><Link href={isKept && one.status === 'draft' ? `/bitacoras/nueva?id=${one.id}` : `/bitacoras/${one.id}`}>{formatDay(one.log_date)}</Link>{one.type !== 'daily' && <span className="cc-note cc-block">{logTypes[one.type]}</span>}</> },
          { key: 'weather', header: 'Clima', cell: (one) => weathers[one.weather] },
          { key: 'what', header: 'Actividades', cell: (one) => [...one.activities, ...one.incidents].join('. ') || '–' },
          { key: 'people', header: 'En obra', numeric: true, cell: (one) => one.workers_present },
          { key: 'photos', header: 'Fotos', numeric: true, cell: (one) => one.photos },
          { key: 'status', header: 'Estado', cell: (one) => (one.status === 'closed' ? <Badge tone="success" icon="check">Cerrada</Badge> : <Badge tone="warning" icon="clock">Abierta</Badge>) },
        ]}
      />
    </section>
  );
}
