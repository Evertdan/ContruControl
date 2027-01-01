'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { useToday } from '@/components/navigation/today';
import { BroughtAt } from '@/components/offline/brought-at';
import { useOffline, useRecords } from '@/components/offline/sync';
import { useSent } from '@/components/offline/use-sent';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadingList, Message, StatePanel } from '@/components/ui/states';
import { dayProblem, hasLaw } from '@/core/people/domain/attendance';
import type { LaborWarning, OvertimeLimits } from '@/core/people/domain/labor';
import { isSundayWorked, type Schedule, sundayNotice, warningsHere, warningText } from '@/core/people/domain/labor-warnings';
import { useAskedId } from '@/components/use-asked-id';
import { useLoad } from '@/components/use-load';
import { formatDay } from '@/core/shared/dates';
import { numberText } from '@/core/shared/number';
import { captureList, everybodyFull, type Line } from '@/lib/offline/attendance';
import { useDay, useWeek } from './use-day';
import { type Choice, WorkerLine } from './worker-line';

type Project = { id: string; name: string; status: string };
/** Missing in what a phone downloaded before: then only the server warns. */
type Company = { schedule?: Schedule; overtime_limits?: OvertimeLimits[] };
type Budget = { id: string; categories: { id: string; name: string }[] };

/** With what this phone downloaded, so it opens the same with and without a signal. */
export function TakeList() {
  const { store, isUnavailable } = useOffline();
  const projects = useRecords<Project>('project')?.filter(({ status }) => status === 'active' || status === 'suspended');
  const today = useToday();
  const [asked, setAsked] = useState<string>();
  const [date, setDate] = useState(today);
  const linked = useAskedId('obra');
  const [saved, setSaved] = useState<string>();
  const active = projects?.filter(({ status }) => status === 'active') ?? [];
  const projectId = asked ?? projects?.find(({ id }) => id === linked)?.id ?? (active.length === 1 ? active[0]!.id : '');
  const lines = useDay(projectId, date);
  const name = projects?.find(({ id }) => id === projectId)?.name;
  const canSave = !saved && lines && lines.some(({ is_paid }) => !is_paid);
  return (
    <Screen title="Pase de lista" subtitle={name && date && `${name} · ${formatDay(date)}`} back="/personal" needs="attendance.write" footer={canSave && <Button type="submit" form="list">Guardar lista</Button>}>
      {isUnavailable ? <Message error title="Este navegador no puede guardar tus capturas" detail="Actualízalo, o sal del modo privado, e intenta de nuevo." />
        : !store || !projects ? <LoadingList label="Preparando la lista" />
        : projects.length === 0 ? <Message title="No tienes obras en curso" detail="Cuando te asignen una, aquí pasarás lista." />
        : saved ? <Done id={saved} projectId={projectId} date={date} onAnother={() => setSaved(undefined)} />
        : (
          <>
            <BroughtAt onlyWithoutSignal />
            <div className="cc-pair">
              <SelectField label="Obra" value={projectId} onChange={(event) => setAsked(event.target.value)}>
                <option value="">Elige una obra</option>
                {projects.map((one) => <option key={one.id} value={one.id}>{one.name}{one.status === 'suspended' && ' (suspendida)'}</option>)}
              </SelectField>
              <TextField label="Fecha" type="date" max={today} value={date} onChange={(event) => setDate(event.target.value)} />
            </div>
            {projectId && date && !lines && <LoadingList label="Buscando al personal de la obra" />}
            {lines?.length === 0 && <Message title="Esta obra no tiene personal" detail="Pide a tu gerente que asigne a los trabajadores." />}
            {lines && lines.length > 0 && <List key={`${projectId}:${date}`} projectId={projectId} date={date} isPast={date < today} lines={lines} onSaved={setSaved} />}
          </>
        )}
    </Screen>
  );
}

const hours = /^\d{1,2}(\.\d{1,2})?$/;
const extraOf = ({ overtime_hours }: Choice) => numberText(overtime_hours.trim());
const isSame = (one: Choice, other: Line['entry']) => other !== null && one.day_fraction === other.day_fraction && Number(extraOf(one)) === Number(other.overtime_hours) && one.budget_category_id === other.budget_category_id && (one.is_holiday ?? false) === (other.is_holiday ?? false);

type ListProps = { projectId: string; date: string; isPast: boolean; lines: Line[]; onSaved: (id: string) => void };
function List({ projectId, date, isPast, lines, onSaved }: ListProps) {
  const { store, syncNow } = useOffline();
  const categories = useRecords<Budget>('budget')?.find(({ id }) => id === projectId)?.categories ?? [];
  const { schedule, overtime_limits: limits } = useRecords<Company>('company')?.[0] ?? {};
  const week = useWeek(date);
  // Only what this person touched: the rest follows what arrives from the server.
  const [touched, setTouched] = useState<Record<string, Choice>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const choiceOf = ({ employee_id, entry }: Line): Choice | undefined => touched[employee_id] ?? entry ?? undefined;
  const present = lines.filter((line) => Number(choiceOf(line)?.day_fraction ?? 0) > 0).length;
  const missing = lines.filter((line) => !choiceOf(line)).length;
  const changed = lines.filter((line) => touched[line.employee_id] && !isSame(touched[line.employee_id]!, line.entry));
  // A day that is over is corrected, and that needs a reason. A worker who had no list yet does not.
  const asksReason = isPast && changed.some(({ entry }) => entry?.version);
  function everybody() {
    const open = lines.filter((line) => !choiceOf(line));
    const left = everybodyFull(open);
    // What this phone downloaded before may not say who is active.
    const problem = open.some(({ status }) => !status) ? 'Faltan datos del personal. Conéctate para actualizarlos o marca a cada persona en su renglón.' : left.length === 0 ? 'No queda personal activo sin marcar. Si falta alguien, márcalo en su renglón.' : undefined;
    setErrors({});
    setFailure(problem);
    setTouched((all) => ({ ...all, ...Object.fromEntries(left.map(({ employee_id, day_fraction }) => [employee_id, { day_fraction, overtime_hours: '0', budget_category_id: null }])) }));
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !store) return;
    const wrong: Record<string, string> = {};
    for (const { employee_id: id, name, pays_overtime } of changed) {
      const { day_fraction, is_holiday } = touched[id]!;
      const overtime_hours = extraOf(touched[id]!);
      const problem = !hours.test(overtime_hours) || Number(overtime_hours) > 16 ? 'Escribe las horas extra, hasta 16.' : dayProblem(name, { day_fraction, overtime_hours, is_holiday }, '0', pays_overtime);
      if (problem) wrong[id] = problem;
    }
    if (asksReason && reason.trim().length < 3) wrong.reason = 'Escribe por qué corriges ese día.';
    setErrors(wrong);
    setFailure(changed.length === 0 ? 'Marca al menos a una persona antes de guardar.' : undefined);
    if (Object.keys(wrong).length > 0 || changed.length === 0) return;
    setBusy(true);
    try {
      const id = await captureList(store, { projectId, date }, changed.map(({ employee_id }) => ({ ...touched[employee_id]!, employee_id, overtime_hours: extraOf(touched[employee_id]!) })), reason.trim() || undefined);
      syncNow();
      onSaved(id);
    } catch {
      setFailure('No pudimos guardar la lista en este dispositivo. Libera espacio e intenta de nuevo.');
      setBusy(false);
    }
  }
  const isOpen = lines.some(({ is_paid }) => !is_paid);
  function warningOf(line: Line): string | undefined {
    const choice = choiceOf(line);
    if (!choice || !schedule || !limits) return undefined;
    const here = { date, day_fraction: choice.day_fraction, overtime_hours: hours.test(extraOf(choice)) ? extraOf(choice) : '0' };
    const others = week.filter((one) => one.employee_id === line.employee_id && !(one.project_id === projectId && one.date === date));
    const warnings = warningsHere([...others, here], [here], schedule, limits);
    return warnings.length > 0 ? warningText(warnings) : undefined;
  }
  const hasSunday = lines.some((line) => isSundayWorked({ date, day_fraction: choiceOf(line)?.day_fraction ?? '0' }));
  return (
    <form id="list" className="cc-form" onSubmit={submit} noValidate>
      <div className="cc-day__name">
        <p role="status"><strong className="cc-day__count">{present}</strong> de {lines.length} presentes</p>
        {isOpen && <Button variant="secondary" onClick={everybody}><Icon name="check" />Todos completos</Button>}
      </div>
      {failure && <Alert tone="error">{failure}</Alert>}
      {hasSunday && <Alert tone="warning">{sundayNotice}</Alert>}
      <ul className="cc-days" aria-label="Personal de la obra">
        {lines.map((line) => <WorkerLine key={line.employee_id} line={line} canBeHoliday={hasLaw(date)} choice={choiceOf(line)} error={errors[line.employee_id]} warning={warningOf(line)} categories={categories} onChange={(choice) => { setTouched((all) => ({ ...all, [line.employee_id]: choice })); setErrors({}); }} />)}
      </ul>
      {missing > 0 && present > 0 && <p className="cc-note">{missing === 1 ? 'Falta marcar a 1 persona.' : `Falta marcar a ${missing} personas.`} Puedes guardar y completarla después.</p>}
      {asksReason && <TextField label="Motivo de la corrección" maxLength={500} value={reason} error={errors.reason} onChange={(event) => setReason(event.target.value)} />}
      {isOpen && <Button type="submit" busy={busy} className="cc-desktop-action">Guardar lista</Button>}
    </form>
  );
}

const outcome = {
  waiting: { icon: 'cloud', title: 'Guardada en este dispositivo', detail: 'Se enviará en cuanto haya señal. Puedes seguir trabajando.' },
  arrived: { icon: 'check', title: 'Lista guardada', detail: 'Ya cuenta para la prenómina.' },
  refused: { icon: 'warning', title: 'El servidor no aceptó esta lista', detail: '' },
  conflict: { icon: 'warning', title: 'Alguien más pasó lista ese día', detail: 'Tu lista sigue guardada en este dispositivo. Compárala con la otra para decidir cuál vale.' },
} as const;

/** It is safe in the phone from the first moment. Here it is seen arriving to the server. */
function Done({ id, projectId, date, onAnother }: { id: string; projectId: string; date: string; onAnother: () => void }) {
  const { state, problem } = useSent(id);
  const { icon, title, detail } = outcome[state];
  return (
    <>
      <StatePanel icon={icon} title={title} detail={state === 'refused' ? `${problem} Corrígela y guárdala de nuevo.` : detail}>
        {state === 'conflict' && <Link className="cc-btn cc-btn--primary" href={`/personal/lista/comparar?id=${id}`}>Comparar listas</Link>}
        <Button variant={state === 'conflict' ? 'secondary' : 'primary'} onClick={onAnother}>{state === 'refused' ? 'Corregir la lista' : 'Ver la lista'}</Button>
        <Link className="cc-btn cc-btn--secondary" href="/inicio">Volver al inicio</Link>
      </StatePanel>
      {state === 'arrived' && hasLaw(date) && <Confirmed projectId={projectId} date={date} />}
    </>
  );
}

/** The server also counts the hours that this phone does not have. Without an answer, nothing else is lost. */
function Confirmed({ projectId, date }: { projectId: string; date: string }) {
  const { data } = useLoad<{ employees: { employee_id: string; name: string; warnings?: LaborWarning[] }[] }>(`/api/attendance?project_id=${projectId}&date=${date}`);
  return data?.employees.map(({ employee_id, name, warnings }) => warnings && <Alert key={employee_id} tone="warning">{warningText(warnings, name)}</Alert>);
}
