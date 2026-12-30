'use client';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextAreaField, TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { canPass, type Status } from '@/core/equipment/domain/status';
import { todayIn } from '@/core/shared/dates';
import { type Equipment, placeOf, states } from '../equipment';
import { ProjectField } from '../equipment-form';

type Props = { equipment: Equipment; onClose: () => void; onDone: () => void };
/** Both carry the version that the person saw: if somebody changed it first, it says so. */
const isOld = (code: string | undefined) => ['VERSION_CONFLICT', 'INVALID_TRANSITION'].includes(code ?? '');

/** Takes it to a project, or back to the company. It leaves the one where it was. */
export function Assign({ equipment, onClose, onDone }: Props) {
  const { busy, problem, send } = useSend();
  const [id] = useState(() => crypto.randomUUID());
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const said = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    if (await send('POST', `/api/equipment/${equipment.id}/events`, { id, type: 'assignment', version: equipment.version, project_id: said.project_id || null, occurred_on: said.occurred_on, until_on: said.until_on || null })) onDone();
  }
  const { fields = {} } = problem ?? {};
  return (
    <Sheet open title="Asignar a una obra" onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {problem && <Alert tone="error" action={isOld(problem.code) && <Button variant="tertiary" onClick={onDone}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
        <p>Hoy está en {equipment.project ? placeOf(equipment) : 'la empresa, sin obra'}.</p>
        <ProjectField label="Nueva obra" name="project_id" defaultValue="" error={fields.project_id} />
        <div className="cc-pair cc-pair--short cc-pair--top cc-dates">
          <TextField label="Desde" type="date" name="occurred_on" max={today} defaultValue={today} error={fields.occurred_on} />
          <TextField label="Hasta (opcional)" type="date" name="until_on" min={today} error={fields.until_on} />
        </div>
        <p className="cc-note">Sale de donde está hoy. «Hasta» es un plan: sigue en la obra hasta que lo asignes a otro lugar.</p>
        <div className="cc-row">
          <Button variant="secondary" className="cc-only-desktop" disabled={busy} onClick={onClose}>Cancelar</Button>
          <Button type="submit" busy={busy}>Asignar equipo</Button>
        </div>
      </form>
    </Sheet>
  );
}

/** A failure is not chosen here: it is reported, and it ends when it is repaired. */
export const nextStates = (from: Status): Status[] => (Object.keys(states) as Status[]).filter((to) => to !== 'failure' && canPass(from, to));

export function ChangeStatus({ equipment, onClose, onDone }: Props) {
  const { busy, problem, send } = useSend();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const said = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    if (await send('POST', `/api/equipment/${equipment.id}/status`, { version: equipment.version, status: said.status, reason: said.reason })) onDone();
  }
  const { fields = {} } = problem ?? {};
  return (
    <Sheet open title="Cambiar estado" onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {problem && <Alert tone="error" action={isOld(problem.code) && <Button variant="tertiary" onClick={onDone}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
        <SelectField label={`Hoy: ${states[equipment.status].label}. Pasa a`} name="status" error={fields.status}>
          {nextStates(equipment.status).map((to) => <option key={to} value={to}>{states[to].label}</option>)}
        </SelectField>
        <TextAreaField label="Motivo" name="reason" rows={2} maxLength={500} error={fields.reason} />
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button>
          <Button type="submit" busy={busy}>Cambiar estado</Button>
        </div>
      </form>
    </Sheet>
  );
}
