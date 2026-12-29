'use client';
import { type FormEvent, type ReactNode, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { initialCategories, type WorkerKind } from '@/core/people/domain/worker';
import { formatPhone } from '@/core/shared/contact';
import { centsOf } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import type { Worker, WorkerList } from './worker';

type Props = { id: string; worker?: Worker; onDone: (worker: Worker) => void; onReload?: () => void; actions?: (busy: boolean) => ReactNode };
const amount = (cents?: number | null) => (cents ? (cents / 100).toFixed(2) : '');

/** Without a worker, it registers a new one and can place them in a project. */
export function WorkerForm({ id, worker, onDone, onReload, actions }: Props) {
  const { busy, problem, send } = useSend();
  // Sending it again after losing the signal does not create another.
  const [newId] = useState(() => crypto.randomUUID());
  const [kind, setKind] = useState<WorkerKind>(worker?.kind ?? 'site');
  const [paysOvertime, setPaysOvertime] = useState(worker?.pays_overtime ?? false);
  // Without them the form still works: the initial categories, and no project.
  const categories = useLoad<WorkerList>('/api/employees?limit=1').data?.categories ?? initialCategories;
  const projects = useLoad<{ data: { id: string; name: string }[] }>('/api/projects?status=active&limit=100').data?.data ?? [];
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const { daily_wage, overtime_rate, project_id, ...written } = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const fields = { ...written, work_hours: numberText(written.work_hours ?? ''), lunch_hours: numberText(written.lunch_hours ?? ''), kind, pays_overtime: paysOvertime, daily_wage_cents: centsOf(daily_wage ?? '') ?? null, overtime_rate_cents: paysOvertime ? centsOf(overtime_rate ?? '') ?? null : null };
    const saved = worker
      ? await send<Worker>('PATCH', `/api/employees/${worker.id}`, { ...fields, version: worker.version })
      : await send<Worker>('POST', '/api/employees', { ...fields, id: newId, project_ids: project_id ? [project_id] : [] });
    if (saved) onDone(saved);
  }
  const errors = problem?.fields ?? {};
  return (
    <form id={id} method="post" className="cc-form" onSubmit={submit} noValidate>
      {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && onReload && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
      <TextField label="Nombre completo" name="name" maxLength={200} defaultValue={worker?.name ?? ''} error={errors.name} />
      <fieldset className="cc-choices">
        <legend>Tipo de personal</legend>
        <div className="cc-options">
          {([['site', 'De obra'], ['office', 'De oficina']] as const).map(([value, label]) => (
            <label key={value} className="cc-choice"><input type="radio" name="kind" value={value} checked={kind === value} onChange={() => setKind(value)} />{label}</label>
          ))}
        </div>
      </fieldset>
      <TextField label="Puesto" name="category" maxLength={60} list={`${id}-categories`} hint="Elige uno o escribe el tuyo." defaultValue={worker?.category ?? ''} error={errors.category} />
      <datalist id={`${id}-categories`}>{categories[kind].map((one) => <option key={one} value={one} />)}</datalist>
      <TextField label="Sueldo por día" name="daily_wage" inputMode="decimal" hint={worker && 'Un cambio cuenta desde hoy; los días ya trabajados conservan su sueldo.'} defaultValue={amount(worker?.daily_wage_cents)} error={errors.daily_wage_cents} />
      <div className="cc-pair">
        <TextField label="Horas de jornada" name="work_hours" inputMode="decimal" defaultValue={worker?.work_hours ?? '8'} error={errors.work_hours} />
        <TextField label="Horas de comida" name="lunch_hours" inputMode="decimal" defaultValue={worker?.lunch_hours ?? '1'} error={errors.lunch_hours} />
      </div>
      <label className="cc-check"><input type="checkbox" checked={paysOvertime} onChange={(event) => setPaysOvertime(event.target.checked)} />Paga horas extra</label>
      {paysOvertime && <TextField label="Pago por hora extra" name="overtime_rate" inputMode="decimal" defaultValue={amount(worker?.overtime_rate_cents)} error={errors.overtime_rate_cents} />}
      <TextField label="Teléfono (opcional)" type="tel" name="phone" defaultValue={worker?.phone ? formatPhone(worker.phone) : ''} error={errors.phone} />
      {!worker && (
        <SelectField label="Obra" name="project_id" defaultValue="" error={errors.project_ids}>
          <option value="">Sin obra por ahora</option>
          {projects.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </SelectField>
      )}
      {actions?.(busy)}
    </form>
  );
}
