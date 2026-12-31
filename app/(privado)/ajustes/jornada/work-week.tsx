'use client';
import { type FormEvent, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { weekDays, weekTotal, type WeekHours, type WeekLimits } from '@/core/settings/domain/work-week';
import { formatDay } from '@/core/shared/dates';
import { numberText } from '@/core/shared/number';
import { permissions } from '@/core/shared/permissions';
import { SettingsTabs } from '../tabs';

type Fields = WeekHours & { wage_includes_rest: boolean | null; wage_zone: 'general' | 'border' };
type Saved = Fields & WeekLimits & { version: number };
const address = '/api/settings/work-week';

export function WorkWeekSettings() {
  const { role } = useMember().organization;
  const { status, data, reload } = useLoad<Saved>(address);
  const [isSaved, setIsSaved] = useState(false);
  const canEdit = Boolean(permissions['organization.update'][role]);
  return (
    <Screen title="Jornada y descanso" back="/ajustes" needs="organization.read" footer={data && canEdit && <Button type="submit" form="work-week">Guardar jornada</Button>}>
      <SettingsTabs />
      {isSaved && <Alert tone="success">Guardamos la jornada y el descanso.</Alert>}
      {status === undefined && !data && <LoadingList label="Cargando la jornada" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar la jornada" onRetry={reload} />}
      {data && !canEdit && <Alert tone="info">Solo un Admin puede cambiar estos datos.</Alert>}
      {data && <WorkWeekForm key={data.version} saved={data} canEdit={canEdit} onEdit={() => setIsSaved(false)} onReload={reload} onDone={() => { setIsSaved(true); reload(); }} />}
    </Screen>
  );
}

type Props = { saved: Saved; canEdit: boolean; onEdit: () => void; onReload: () => void; onDone: () => void };
function WorkWeekForm({ saved: { limit, next_limit, version, ...saved }, canEdit, onEdit, onReload, onDone }: Props) {
  const { busy, problem, send } = useSend();
  const [fields, setFields] = useState<Fields>(saved);
  const errors = problem?.fields ?? {};
  const change = (some: Partial<Fields>) => setFields((all) => ({ ...all, ...some }));
  const week = Object.fromEntries(weekDays.map(([name]) => [name, numberText(fields[name]).trim()])) as WeekHours;
  const total = weekTotal(week);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    onEdit();
    if (await send('PATCH', address, { ...fields, ...week, version })) onDone();
  }
  return (
    <form id="work-week" onSubmit={submit} noValidate>
      <fieldset className="cc-form cc-fieldset" disabled={!canEdit}>
        <legend className="cc-hidden">Jornada y descanso</legend>
        <Alert tone="info">La prenómina todavía no usa estos datos.</Alert>
        {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
        <section className="cc-card cc-section" aria-labelledby="hours">
          <h2 id="hours">Horas de cada día</h2>
          <div className="cc-pair cc-pair--short cc-pair--top">
            {weekDays.map(([name, label]) => <TextField key={name} label={label} inputMode="decimal" autoComplete="off" value={fields[name]} error={errors[name]} onChange={(event) => change({ [name]: event.target.value })} />)}
          </div>
          <dl className="cc-facts" aria-live="polite"><div className="cc-facts__total"><dt>Total de la semana</dt><dd>{total === undefined ? 'Revisa las horas' : `${total} de ${limit.hours} horas`}</dd></div></dl>
          {total !== undefined && total > limit.hours && <Alert tone="warning">Pasa del máximo de {limit.year}: no se puede guardar. Baja las horas; lo que se trabaje de más se anota como hora extra.</Alert>}
          {next_limit && <Alert tone="info">Desde el {formatDay(next_limit.starts_on)}, el máximo baja a {next_limit.hours} horas por semana.</Alert>}
        </section>
        <fieldset className="cc-choices">
          <legend>¿El sueldo por día ya incluye el descanso?</legend>
          <div className="cc-options cc-options--two">
            {([['Sí', true], ['No', false]] as const).map(([label, value]) => <label key={label} className="cc-choice"><input type="radio" name="wage_includes_rest" checked={fields.wage_includes_rest === value} onChange={() => change({ wage_includes_rest: value })} />{label}</label>)}
          </div>
          {fields.wage_includes_rest === null && <p className="cc-note">Todavía no contestas esta pregunta.</p>}
        </fieldset>
        <fieldset className="cc-choices">
          <legend>Zona del salario mínimo</legend>
          <div className="cc-options cc-options--two">
            {([['General', 'general'], ['Frontera norte', 'border']] as const).map(([label, value]) => <label key={value} className="cc-choice"><input type="radio" name="wage_zone" checked={fields.wage_zone === value} onChange={() => change({ wage_zone: value })} />{label}</label>)}
          </div>
        </fieldset>
        {canEdit && <Button type="submit" busy={busy} className="cc-desktop-action">Guardar jornada</Button>}
      </fieldset>
    </form>
  );
}
