'use client';
import Link from 'next/link';
import { useState } from 'react';
import { PdfSheet } from '@/components/files/pdf-sheet';
import { Screen } from '@/components/navigation/screen';
import { momentName } from '@/components/offline/describe';
import { useRecords } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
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

const sections = [['material', 'Materiales'], ['decision', 'Decisiones'], ['person', 'Personal']] as const;
const percent = (progress: Parameters<typeof percentOf>[0]) => (percentOf(progress) ? `${percentOf(progress)} %` : '–');
function Result({ of }: { of: keyof typeof results }) {
  return <Badge tone={of === 'suspended' ? 'warning' : 'success'} icon={of === 'suspended' ? 'clock' : 'check'}>{results[of]}</Badge>;
}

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
  const resume = <Link className="cc-btn cc-btn--primary" href={`/bitacoras/nueva?id=${id}`}>Seguir escribiendo</Link>;
  const noteButton = (variant: 'primary' | 'secondary') => <Button variant={variant} onClick={() => setIsNoting(true)}><Icon name="add" />Agregar nota aclaratoria</Button>;
  const desktop = log && (
    <>
      <Button variant="secondary" onClick={() => setIsPrinting(true)}><Icon name="download" />Descargar PDF</Button>
      {isClosed ? noteButton('primary') : resume}
    </>
  );
  const listOf = (kind: string, title: string, place: string) => {
    const own = log!.entries.filter((one) => one.kind === kind);
    return own.length > 0 && (
      <section key={kind} className={`cc-card cc-section ${place}`} aria-labelledby={`log-${kind}`}>
        <h2 id={`log-${kind}`}>{kind === 'incident' && own.length === 1 ? 'Incidente' : title}</h2>
        <ul className="cc-stack">{own.map((one) => <li key={one.id}>{one.description}{entryDetail(one) && <span className="cc-note cc-block">{entryDetail(one)}</span>}</li>)}</ul>
      </section>
    );
  };
  return (
    <Screen title={log ? `Bitácora del ${formatDay(log.log_date)}` : 'Bitácora'} subtitle={log && [project, log.type !== 'daily' && logTypes[log.type], log.folio].filter(Boolean).join(' · ')} back="/bitacoras" needs="daily_log.read" footer={log && (isClosed ? noteButton('secondary') : resume)} action={desktop}>
      {status === undefined && <LoadingList label="Cargando la bitácora" />}
      {status === 404 && <Message title="No encontramos esta bitácora" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !log && <LoadProblem status={status} title="No pudimos cargar la bitácora" onRetry={reload} />}
      {log && (
        <>
          {isClosed ? <Alert tone="info">Cerrada{log.closer && ` por ${log.closer}`}{log.closed_at && `, ${momentName(log.closed_at, now)}`}. Ya no se puede cambiar, solo aclarar.</Alert> : <Alert tone="warning">Sigue abierta. Ciérrala cuando termine el día.</Alert>}
          <div className="cc-only-phone"><Button variant="secondary" onClick={() => setIsPrinting(true)}>Bitácora en PDF</Button></div>
          <div className="cc-log">
            <div>
              {activities.length > 0 && (
                <section className="cc-card cc-section cc-log__activities" aria-label="Actividades">
                  <div className="cc-only-desktop">
                    <DataTable
                      caption="Actividades" rows={activities} rowKey={(one) => one.id} empty={null}
                      columns={[
                        { key: 'what', header: 'Actividad', cell: (one) => one.description },
                        { key: 'place', header: 'Lugar', cell: (one) => one.payload.location ?? '–' },
                        { key: 'progress', header: 'Avance', numeric: true, cell: (one) => percent(one.payload.progress) },
                        { key: 'result', header: 'Resultado', cell: (one) => <Result of={one.payload.result as keyof typeof results} /> },
                      ]}
                    />
                  </div>
                  <div className="cc-only-phone">
                    <h2>Actividades</h2>
                    <ul className="cc-stack">
                      {activities.map((one) => (
                        <li key={one.id} className="cc-split">
                          <span>{one.description}<span className="cc-note cc-block">{one.payload.location}</span>{one.payload.result !== 'advanced' && <Result of={one.payload.result as keyof typeof results} />}</span>
                          <strong>{percent(one.payload.progress)}</strong>
                        </li>
                      ))}
                    </ul>
                  </div>
                </section>
              )}
              {photos.length > 0 && (
                <section className="cc-card cc-section cc-log__photos" aria-labelledby="log-photos">
                  <h2 id="log-photos">Fotos</h2>
                  <ul className="cc-photos">
                    {photos.map((one, place) => (
                      <li key={one.id}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- a private file, already small */}
                        <a href={`/api/files/${one.id}`} target="_blank" rel="noreferrer"><img src={`/api/files/${one.id}?size=thumbnail`} alt={`Foto ${place + 1} del día`} loading="lazy" /></a>
                        <a className="cc-btn cc-btn--tertiary" href={`/api/files/${one.id}?download=true`} aria-label={`Descargar foto ${place + 1}`}>Descargar</a>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {sections.map(([kind, title]) => listOf(kind, title, 'cc-log__rest'))}
            </div>
            <div>
              <section className="cc-card cc-section cc-log__day" aria-label="El día">
                <h2 className="cc-only-desktop">El día</h2>
                <dl className="cc-facts">
                  <div><dt>Clima</dt><dd>{weathers[log.weather]}</dd></div>
                  <div><dt>En obra</dt><dd>{log.workers_present === 1 ? '1 persona' : `${log.workers_present} personas`}</dd></div>
                </dl>
              </section>
              {listOf('incident', 'Incidentes', 'cc-log__incident')}
              {log.notes && log.notes.length > 0 && (
                <section className="cc-card cc-section cc-log__notes" aria-labelledby="log-notes">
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
