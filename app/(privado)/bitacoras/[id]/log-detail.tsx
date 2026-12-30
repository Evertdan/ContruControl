'use client';
import Link from 'next/link';
import { useState } from 'react';
import { PdfSheet } from '@/components/files/pdf-sheet';
import { Screen } from '@/components/navigation/screen';
import { momentName } from '@/components/offline/describe';
import { useRecords } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useLoad } from '@/components/use-load';
import { logTypes, results, weathers } from '@/core/daily-logs/domain/daily-log';
import { formatDay } from '@/core/shared/dates';
import type { SavedLog } from '@/lib/offline/daily-logs';
import { entryDetail, percentOf } from '../entry-names';
import { AddNote } from './add-note';

const sections = [['material', 'Materiales'], ['incident', 'Incidentes'], ['decision', 'Decisiones'], ['person', 'Personal']] as const;

/** A log as the server has it. Once closed, it is only clarified. */
export function LogDetail({ id }: { id: string }) {
  const { status, data: log, reload } = useLoad<SavedLog>(`/api/daily-logs/${id}`);
  const project = useRecords<{ id: string; name: string }>('project')?.find((one) => one.id === log?.project_id)?.name;
  const [now] = useState(() => new Date());
  const [isNoting, setIsNoting] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const isClosed = log?.status === 'closed';
  const activities = log?.entries.filter(({ kind }) => kind === 'activity') ?? [];
  const photos = log?.photos?.filter((one) => one.status === 'ready') ?? [];
  const action = log && (isClosed
    ? <Button variant="secondary" onClick={() => setIsNoting(true)}>Agregar nota aclaratoria</Button>
    : <Link className="cc-btn cc-btn--primary" href={`/bitacoras/nueva?id=${id}`}>Seguir escribiendo</Link>);
  const desktop = log && (
    <>
      <Button variant="secondary" onClick={() => setIsPrinting(true)}><Icon name="download" />Descargar PDF</Button>
      {action}
    </>
  );
  return (
    <Screen title={log ? `Bitácora del ${formatDay(log.log_date)}` : 'Bitácora'} subtitle={log && [project, log.type !== 'daily' && logTypes[log.type], log.folio].filter(Boolean).join(' · ')} back="/bitacoras" needs="daily_log.read" footer={action} action={desktop}>
      {status === undefined && <LoadingList label="Cargando la bitácora" />}
      {status === 404 && <Message title="No encontramos esta bitácora" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !log && <LoadProblem status={status} title="No pudimos cargar la bitácora" onRetry={reload} />}
      {log && (
        <>
          {isClosed ? <Alert tone="info">Cerrada{log.closer && ` por ${log.closer}`}{log.closed_at && `, ${momentName(log.closed_at, now)}`}. Ya no se puede cambiar, solo aclarar.</Alert> : <Alert tone="warning">Sigue abierta. Ciérrala cuando termine el día.</Alert>}
          <div className="cc-only-phone"><Button variant="secondary" onClick={() => setIsPrinting(true)}>Bitácora en PDF</Button></div>
          <div className="cc-company">
            <div className="cc-stack">
              <section className="cc-card" aria-label="El día">
                <dl className="cc-facts">
                  <div><dt>Clima</dt><dd>{weathers[log.weather]}</dd></div>
                  <div><dt>En obra</dt><dd>{log.workers_present === 1 ? '1 persona' : `${log.workers_present} personas`}</dd></div>
                </dl>
              </section>
            </div>
            <div className="cc-company__main">
              {activities.length > 0 && (
                <section className="cc-card">
                  <DataTable
                    caption="Actividades" rows={activities} rowKey={(one) => one.id} empty={null}
                    columns={[
                      { key: 'what', header: 'Actividad', cell: (one) => one.description },
                      { key: 'place', header: 'Lugar', cell: (one) => one.payload.location ?? '–' },
                      { key: 'progress', header: 'Avance', numeric: true, cell: (one) => (percentOf(one.payload.progress) ? `${percentOf(one.payload.progress)} %` : '–') },
                      { key: 'result', header: 'Resultado', cell: (one) => results[one.payload.result as keyof typeof results] },
                    ]}
                  />
                </section>
              )}
              {photos.length > 0 && (
                <section className="cc-card cc-section" aria-labelledby="log-photos">
                  <h2 id="log-photos">Fotos</h2>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a private file, already small */}
                  <ul className="cc-photos">{photos.map((one, place) => <li key={one.id}><a href={`/api/files/${one.id}`} target="_blank" rel="noreferrer"><img src={`/api/files/${one.id}`} alt={`Foto ${place + 1} del día`} loading="lazy" /></a></li>)}</ul>
                </section>
              )}
            </div>
            <div className="cc-stack">
              {sections.map(([kind, title]) => {
                const own = log.entries.filter((one) => one.kind === kind);
                return own.length > 0 && (
                  <section key={kind} className="cc-card cc-section" aria-labelledby={`log-${kind}`}>
                    <h2 id={`log-${kind}`}>{title}</h2>
                    <ul className="cc-stack">{own.map((one) => <li key={one.id}>{one.description}{entryDetail(one) && <span className="cc-note cc-block">{entryDetail(one)}</span>}</li>)}</ul>
                  </section>
                );
              })}
              {log.notes && log.notes.length > 0 && (
                <section className="cc-card cc-section" aria-labelledby="log-notes">
                  <h2 id="log-notes">Notas aclaratorias</h2>
                  <ul className="cc-stack">{log.notes.map((one) => <li key={one.id}>{one.body}<span className="cc-note cc-block">{[one.author, momentName(one.created_at, now)].filter(Boolean).join(' · ')}</span></li>)}</ul>
                </section>
              )}
            </div>
          </div>
          {isPrinting && <PdfSheet title="Bitácora en PDF" address={`/api/daily-logs/${id}/pdf`} gone="No encontramos esta bitácora." name={`${log.folio ?? 'Bitácora'} ${log.log_date}`} onClose={() => setIsPrinting(false)} />}
          {isNoting && <AddNote id={id} onClose={() => setIsNoting(false)} onDone={() => { setIsNoting(false); reload(); }} />}
        </>
      )}
    </Screen>
  );
}
