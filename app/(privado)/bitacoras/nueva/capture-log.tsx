'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { useOffline, useRecords } from '@/components/offline/sync';
import { useSent } from '@/components/offline/use-sent';
import { useAskedId } from '@/components/use-asked-id';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { LoadingList, Message, StatePanel } from '@/components/ui/states';
import { type LogType, logTypes } from '@/core/daily-logs/domain/daily-log';
import { formatDay, todayIn } from '@/core/shared/dates';
import type { LogOf } from '@/lib/offline/daily-logs';
import { useLog } from '../use-log';
import { ClosedDay } from './closed-day';
import { LogForm, SaveButtons, type Saved } from './log-form';

type Project = { id: string; name: string; status: string };
/** Several logs of the same day can have the other types, so each place gets its own id. */
type Place = { projectId?: string; date: string; type: LogType; id: string };

/** The log of a day. It opens and saves the same with and without a signal. */
export function CaptureLog() {
  const { store, isUnavailable } = useOffline();
  const projects = useRecords<Project>('project')?.filter(({ status }) => status === 'active' || status === 'suspended');
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  const [own] = useState(() => crypto.randomUUID());
  // One that was already started opens again by its id. Without it, the day of today.
  const askedId = useAskedId();
  const linked = useAskedId('obra');
  const asked = useRecords<{ id: string; project_id: string; type: LogType; log_date: string }>('daily_log')?.find((one) => one.id === askedId);
  const [chosen, setPlace] = useState<Place>();
  const place = chosen ?? (asked ? { projectId: asked.project_id, date: asked.log_date, type: asked.type, id: asked.id } : { date: today, type: 'daily', id: own });
  const [saved, setSaved] = useState<Saved>();
  const active = projects?.filter(({ status }) => status === 'active') ?? [];
  const projectId = place.projectId ?? projects?.find((one) => one.id === linked)?.id ?? (active.length === 1 ? active[0]!.id : '');
  const { date, type, id } = place;
  const log: LogOf | undefined = projectId && date ? { projectId, date, type, id } : undefined;
  const [turn, setTurn] = useState(0);
  const shown = useLog(log, turn);
  const isClosed = shown?.status === 'closed' || shown?.isClosing;
  const name = projects?.find((one) => one.id === projectId)?.name;
  const change = (part: Partial<Place>) => setPlace({ ...place, ...part, id: crypto.randomUUID() });
  const canSave = !saved && shown && !isClosed;
  const title = type === 'daily' && date === today ? 'Bitácora de hoy' : 'Bitácora';
  return (
    <Screen title={title} subtitle={name && date && `${name} · ${formatDay(date)}`} back="/bitacoras" needs="daily_log.create" footer={canSave && <div className="cc-row"><SaveButtons /></div>}>
      {isUnavailable ? <Message error title="Este navegador no puede guardar tus capturas" detail="Actualízalo, o sal del modo privado, e intenta de nuevo." />
        : !store || !projects ? <LoadingList label="Preparando la bitácora" />
        : projects.length === 0 ? <Message title="No tienes obras en curso" detail="Cuando te asignen una, aquí llevarás su bitácora." />
        : saved ? <Done saved={saved} where={`${formatDay(date)} · ${name}`} onEdit={() => setSaved(undefined)} />
        : (
          <>
            <div className="cc-pair">
              <SelectField label="Obra" value={projectId} onChange={(event) => change({ projectId: event.target.value })}>
                <option value="">Elige una obra</option>
                {projects.map((one) => <option key={one.id} value={one.id}>{one.name}{one.status === 'suspended' && ' (suspendida)'}</option>)}
              </SelectField>
              <TextField label="Fecha" type="date" max={today} value={date} onChange={(event) => change({ projectId, date: event.target.value })} />
              <SelectField label="Tipo de bitácora" value={type} onChange={(event) => change({ projectId, type: event.target.value as LogType })}>
                {Object.entries(logTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </SelectField>
            </div>
            {log && !shown && <LoadingList label="Buscando la bitácora de ese día" />}
            {log && shown && isClosed && <ClosedDay log={log} shown={shown} onChange={() => setTurn(turn + 1)} />}
            {log && canSave && <LogForm key={JSON.stringify(log)} log={log} shown={shown} onSaved={setSaved} onClosed={() => setTurn(turn + 1)} />}
          </>
        )}
    </Screen>
  );
}

/** It is safe in the phone from the first moment. Here it is seen arriving to the server. */
function Done({ saved: { id, photos }, where, onEdit }: { saved: Saved; where: string; onEdit: () => void }) {
  const { state, problem } = useSent(id ?? '');
  const isWrong = state === 'refused' || state === 'conflict';
  const { title, detail } = !id ? { title: 'Fotos guardadas en este dispositivo', detail: `${where}. Se subirán en cuanto haya señal.` } : {
    waiting: { title: 'Guardada en este dispositivo', detail: `${where}. Se enviará en cuanto haya señal.` },
    arrived: { title: 'Bitácora guardada', detail: `${where}. Puedes editarla hasta que cierre el día.` },
    refused: { title: 'El servidor no aceptó esta bitácora', detail: problem },
    conflict: { title: 'Alguien más cambió esta bitácora', detail: 'Lo tuyo sigue guardado en este dispositivo. Elige qué datos se quedan.' },
  }[state];
  return (
    <StatePanel icon={isWrong ? 'warning' : state === 'waiting' || !id ? 'cloud' : 'check'} title={title} detail={detail}>
      {id && photos > 0 && <p className="cc-note">{photos === 1 ? '1 foto se sube' : `${photos} fotos se suben`} después de la bitácora.</p>}
      {state === 'conflict' ? <Link className="cc-btn cc-btn--primary" href={`/bitacoras/comparar?id=${id}`}>Comparar</Link>
        : isWrong ? <Link className="cc-btn cc-btn--primary" href="/pendientes">Ver lo que falta por subir</Link> : <Link className="cc-btn cc-btn--primary" href="/inicio">Volver al inicio</Link>}
      <Button variant="secondary" onClick={onEdit}>Seguir editando</Button>
      <Link className="cc-btn cc-btn--tertiary" href="/bitacoras">Ver bitácoras</Link>
    </StatePanel>
  );
}
