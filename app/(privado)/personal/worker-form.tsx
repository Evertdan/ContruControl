'use client';
import { type FormEvent, type ReactNode, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { useToday } from '@/components/navigation/today';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { initialCategories, type WorkerKind } from '@/core/people/domain/worker';
import { formatPhone } from '@/core/shared/contact';
import { formatDay } from '@/core/shared/dates';
import { centsOf, formatMxn } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import { changesOf, tradeNames, type Worker, type WorkerList } from './worker';

type Props = { id: string; worker?: Worker; onDone: (worker: Worker) => void; onReload?: () => void; actions?: (busy: boolean) => ReactNode };
const amount = (cents?: number | null) => (cents ? (cents / 100).toFixed(2) : '');

/** The wage is already saved: this only tells what to review. */
export function WageWarnings({ warnings, onContinue }: { warnings: string[]; onContinue: () => void }) {
  return (
    <div className="cc-form">
      <Alert tone="success">Guardamos los datos.</Alert>
      {warnings.map((one) => <Alert key={one} tone="warning">{one}</Alert>)}
      <Button autoFocus onClick={onContinue}>Continuar</Button>
    </div>
  );
}

/** Without a worker, it registers a new one and can place them in a project. */
export function WorkerForm({ id, worker, onDone, onReload, actions }: Props) {
  const { busy, problem, send } = useSend();
  // Sending it again after losing the signal does not create another.
  const [newId] = useState(() => crypto.randomUUID());
  const [kind, setKind] = useState<WorkerKind>(worker?.kind ?? 'site');
  const [paysOvertime, setPaysOvertime] = useState(worker?.pays_overtime ?? false);
  const [wage, setWage] = useState(amount(worker?.daily_wage_cents));
  const [rate, setRate] = useState(amount(worker?.overtime_rate_cents));
  const today = useToday();
  const [chosenDay, setChosenDay] = useState<string>();
  const isOtherWage = worker && centsOf(wage) !== worker.daily_wage_cents;
  const isOtherRate = worker && (paysOvertime ? centsOf(rate) ?? null : null) !== (worker.overtime_rate_cents ?? null);
  const isNew = isOtherWage || isOtherRate;
  const [wages, rates] = [changesOf(worker?.wages, 'daily_wage_cents'), changesOf(worker?.wages, 'overtime_rate_cents')];
  // Without another amount, it is the day when the current wage started, which can be corrected.
  const start = wages.at(-1)?.starts_on;
  const day = chosenDay ?? (isNew ? today : start ?? today);
  // Moving the current wage does not replace it, only the ones between both days.
  const lost = isOtherWage ? wages : isNew ? [] : wages.slice(0, -1);
  const replaced = [...lost.map((one) => ({ ...one, name: 'el sueldo' })), ...(isOtherRate ? rates.map((one) => ({ ...one, name: 'el pago por hora extra' })) : [])].filter((one) => one.cents !== null && day && day < one.starts_on);
  // Without them the form still works: the initial categories, the trade that the worker has, and no project.
  const lists = useLoad<WorkerList>('/api/employees?limit=1').data;
  const categories = lists?.categories ?? initialCategories;
  const trades = [...new Set([...(worker?.trade ? [worker.trade] : []), ...(lists?.trades ?? [])])];
  const projects = useLoad<{ data: { id: string; name: string }[] }>('/api/projects?status=active&limit=100').data?.data ?? [];
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const { project_id, wage_includes_rest, ...written } = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const fields = { ...written, work_hours: numberText(written.work_hours ?? ''), lunch_hours: numberText(written.lunch_hours ?? ''), kind, wage_includes_rest: wage_includes_rest ? wage_includes_rest === 'yes' : null, pays_overtime: paysOvertime, daily_wage_cents: centsOf(wage) ?? null, overtime_rate_cents: paysOvertime ? centsOf(rate) ?? null : null };
    const saved = worker
      ? await send<Worker>('PATCH', `/api/employees/${worker.id}`, { ...fields, ...((isNew || (start && day !== start)) && { wage_from: day }), version: worker.version })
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
      <TextField label="Sueldo por día" inputMode="decimal" value={wage} onChange={(event) => setWage(event.target.value)} error={errors.daily_wage_cents} />
      <SelectField label="¿El sueldo ya incluye el descanso?" name="wage_includes_rest" defaultValue={{ true: 'yes', false: 'no' }[String(worker?.wage_includes_rest)] ?? ''} error={errors.wage_includes_rest}>
        <option value="">Como la empresa</option>
        <option value="yes">Sí</option>
        <option value="no">No</option>
      </SelectField>
      <SelectField label="Oficio para el sueldo mínimo (opcional)" name="trade" hint="Sirve para avisarte si el sueldo es menor que el de su oficio." defaultValue={worker?.trade ?? ''} error={errors.trade}>
        <option value="">Ninguno</option>
        {trades.map((one) => <option key={one} value={one}>{tradeNames[one] ?? one}</option>)}
      </SelectField>
      <div className="cc-pair">
        <TextField label="Horas de jornada" name="work_hours" inputMode="decimal" defaultValue={worker?.work_hours ?? '8'} error={errors.work_hours} />
        <TextField label="Horas de comida" name="lunch_hours" inputMode="decimal" defaultValue={worker?.lunch_hours ?? '1'} error={errors.lunch_hours} />
      </div>
      <label className="cc-check"><input type="checkbox" checked={paysOvertime} onChange={(event) => setPaysOvertime(event.target.checked)} />Paga horas extra</label>
      {paysOvertime && <TextField label="Pago por hora extra" inputMode="decimal" value={rate} onChange={(event) => setRate(event.target.value)} error={errors.overtime_rate_cents} />}
      {(isNew || start) && <TextField label="Desde qué día" type="date" max={today} value={day} onChange={(event) => setChosenDay(event.target.value)} hint="Cuenta en las listas de ese día en adelante que todavía no se guardan." error={errors.wage_from} />}
      {replaced.map(({ name, cents, starts_on }) => <Alert key={name + starts_on} tone="warning">Reemplaza {name} de {formatMxn(BigInt(cents!))} que empezó el {formatDay(starts_on)}.</Alert>)}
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
