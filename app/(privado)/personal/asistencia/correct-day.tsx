'use client';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { type Entry, hasLaw } from '@/core/people/domain/attendance';
import { numberText } from '@/core/shared/number';
import { dayName, fractions } from './days';

type Saved = Omit<Entry, 'employee_id' | 'version'> & { version: number; is_paid: boolean };
type Worker = { employee_id: string; pays_overtime: boolean; saved: Saved | null };
type Props = { projectId: string; employee_id: string; name: string; date: string; isPast: boolean; onDone: () => void; onClose: () => void };

/** One day of one worker, over the list that the server has now. */
export function CorrectDay(props: Props) {
  const { projectId, employee_id, name, date, onClose } = props;
  const { status, data, reload } = useLoad<{ employees: Worker[] }>(`/api/attendance?project_id=${projectId}&date=${date}`);
  const worker = data?.employees.find((one) => one.employee_id === employee_id);
  return (
    <Sheet open title="Corregir asistencia" onClose={onClose}>
      <p><strong>{name}</strong><span className="cc-note cc-block">{dayName(date)}{worker && !worker.saved && ' · sin lista'}</span></p>
      {status === undefined && <LoadingList label="Cargando ese día" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar ese día" onRetry={reload} />}
      {data && !worker && <Message title="Ya no está en la lista de ese día" />}
      {worker && <DayForm key={worker.saved?.version ?? 0} {...props} worker={worker} onReload={reload} />}
    </Sheet>
  );
}

function DayForm({ projectId, employee_id, date, isPast, worker: { pays_overtime, saved }, onDone, onClose, onReload }: Props & { worker: Worker; onReload: () => void }) {
  const { busy, problem, send } = useSend();
  const [fraction, setFraction] = useState(saved?.day_fraction ?? '1');
  const [isHoliday, setIsHoliday] = useState(saved?.is_holiday ?? false);
  // A day that is over and already had a list needs a reason.
  const asksReason = isPast && saved !== null;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const { overtime = '0', reason = '' } = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const entry = { employee_id, version: saved?.version ?? null, day_fraction: fraction, overtime_hours: fraction === '0' ? '0' : numberText(overtime) || '0', entry_time: saved?.entry_time ?? null, exit_time: saved?.exit_time ?? null, budget_category_id: saved?.budget_category_id ?? null, ...(hasLaw(date) && { is_holiday: isHoliday }) };
    if (await send('PUT', '/api/attendance', { project_id: projectId, date, reason, entries: [entry] })) onDone();
  }
  const other = problem && (Object.entries(problem.fields).find(([field]) => field !== 'reason')?.[1] ?? (problem.fields.reason ? undefined : problem.message));
  return (
    <form className="cc-form" onSubmit={submit} noValidate>
      {other && <Alert tone="error" action={problem?.code === 'VERSION_CONFLICT' && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{other}</Alert>}
      <fieldset className="cc-choices">
        <legend>¿Cómo asistió?</legend>
        <div className="cc-options">
          {(['1', '0.5', '0'] as const).map((value) => <label key={value} className="cc-choice"><input type="radio" name="fraction" checked={fraction === value} onChange={() => setFraction(value)} />{value === '0' && isHoliday ? 'No trabajó' : fractions[value].label}</label>)}
        </div>
      </fieldset>
      {hasLaw(date) && <label className="cc-check"><input type="checkbox" checked={isHoliday} onChange={(event) => setIsHoliday(event.target.checked)} />Festivo</label>}
      {pays_overtime && fraction !== '0' && <TextField label="Horas extra" name="overtime" inputMode="decimal" defaultValue={saved?.overtime_hours ?? '0'} />}
      {asksReason && <TextField label="Motivo" name="reason" maxLength={500} error={problem?.fields.reason} />}
      <div className="cc-row">
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button type="submit" busy={busy}>Guardar</Button>
      </div>
    </form>
  );
}
