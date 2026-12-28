'use client';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { workerStatuses, type WorkerStatus } from '@/core/people/domain/worker';
import { todayIn } from '@/core/shared/dates';
import type { Worker } from '../worker';
import { OwedNote } from './owed';

type Props = { worker: Worker; onDone: () => void; onClose: () => void };

/** Nobody is deleted: the last day closes their projects, and the history stays. */
export function Terminate({ worker, seesPay, onDone, onClose }: Props & { seesPay: boolean }) {
  const { busy, problem, send } = useSend();
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const last_day = String(new FormData(event.currentTarget).get('last_day'));
    if (await send('POST', `/api/employees/${worker.id}/status`, { status: 'terminated', ...(last_day && { last_day }) })) onDone();
  }
  return (
    <Sheet open title="Dar de baja" onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {problem && !problem.fields.last_day && <Alert tone="error">{problem.message}</Alert>}
        <p>
          {`${worker.name.split(/\s+/)[0]} deja de aparecer en el pase de lista. Su historial y recibos se conservan.`}
          {seesPay && <> <OwedNote id={worker.id} /></>}
        </p>
        <TextField label="Último día" name="last_day" type="date" max={today} defaultValue={today} error={problem?.fields.last_day} />
        <div className="cc-row">
          <Button variant="secondary" onClick={onClose}>Volver</Button>
          <Button type="submit" variant="danger" busy={busy}>Dar de baja</Button>
        </div>
      </form>
    </Sheet>
  );
}

const present = (Object.keys(workerStatuses) as WorkerStatus[]).filter((status) => status !== 'terminated');

/** Resting, sick or injured: still in the company. */
export function ChangeStatus({ worker, onDone, onClose }: Props) {
  const { busy, problem, send } = useSend();
  const [status, setStatus] = useState(worker.status);
  const save = async () => { if (await send('POST', `/api/employees/${worker.id}/status`, { status })) onDone(); };
  return (
    <Sheet open title="Cambiar estado" onClose={() => { if (!busy) onClose(); }}>
      <div className="cc-form">
        {problem && <Alert tone="error">{problem.message}</Alert>}
        <fieldset className="cc-choices">
          <legend>¿Cómo está hoy?</legend>
          <div className="cc-options">
            {present.map((one) => <label key={one} className="cc-choice"><input type="radio" name="status" value={one} checked={status === one} onChange={() => setStatus(one)} />{workerStatuses[one]}</label>)}
          </div>
        </fieldset>
        <div className="cc-row">
          <Button variant="secondary" onClick={onClose}>Volver</Button>
          <Button busy={busy} onClick={() => void save()}>Guardar</Button>
        </div>
      </div>
    </Sheet>
  );
}
