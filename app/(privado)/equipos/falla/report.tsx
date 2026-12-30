'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { PickPhotos } from '@/components/files/pick-photos';
import { useOffline } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextAreaField, TextField } from '@/components/ui/field';
import { todayIn } from '@/core/shared/dates';
import { captureFailure, type Report as Said } from '@/lib/offline/equipment';
import type { Prepared } from '@/lib/offline/photos';
import { Capture, type Machine } from '../capture';
import { canWork, failureTypes } from '../equipment';

/** What is wrong with a machine, also without a signal. */
export function Report() {
  return <Capture title="Reportar falla" saved="Falla reportada">{(props) => <Form {...props} />}</Capture>;
}

function Form({ machines, chosen, onSaved }: { machines: Machine[]; chosen: string; onSaved: (operation: string) => void }) {
  const { store, syncNow } = useOffline();
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  const [severity, setSeverity] = useState<Said['severity']>();
  const [files, setFiles] = useState<Prepared[]>([]);
  const [errors, setErrors] = useState<Partial<Record<keyof Said, string>>>({});
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy || !store) return;
    const said = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const [equipment_id, description] = [chosen || said.equipment_id || '', said.description?.trim() ?? ''];
    const wrong = {
      ...(!equipment_id && { equipment_id: 'Elige el equipo.' }), ...(!said.failure_type && { failure_type: 'Elige el tipo de falla.' }), ...(description.length < 3 && { description: 'Escribe qué pasa, en al menos 3 letras.' }),
      ...(!severity && { severity: 'Indica si puede seguir trabajando.' }), ...((!said.occurred_on || said.occurred_on > today) && { occurred_on: 'Elige una fecha que ya pasó.' }),
    };
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    setIsBusy(true);
    setHasFailed(false);
    try {
      const operation = await captureFailure(store, { equipment_id, failure_type: said.failure_type as Said['failure_type'], severity: severity!, description, occurred_on: said.occurred_on! }, files);
      syncNow();
      onSaved(operation);
    } catch {
      setHasFailed(true);
      setIsBusy(false);
    }
  }
  return (
    <form className="cc-form cc-report" onSubmit={submit} noValidate>
      {hasFailed && <Alert tone="error">No pudimos guardarla en este dispositivo. Libera espacio e intenta de nuevo.</Alert>}
      {!chosen && (
        <SelectField label="Equipo" name="equipment_id" defaultValue="" error={errors.equipment_id}>
          <option value="">Elige uno</option>
          {machines.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </SelectField>
      )}
      <fieldset className="cc-choices">
        <legend>Tipo de falla</legend>
        <div className="cc-options cc-options--two">{Object.entries(failureTypes).map(([value, label]) => <label key={value} className="cc-choice"><input type="radio" name="failure_type" value={value} />{label}</label>)}</div>
        {errors.failure_type && <p className="cc-field__error" role="alert">{errors.failure_type}</p>}
      </fieldset>
      <TextAreaField label="Qué pasa" name="description" rows={3} maxLength={500} error={errors.description} />
      <fieldset className="cc-choices">
        <legend>¿Puede seguir trabajando?</legend>
        <div className="cc-options cc-options--three">{(Object.entries(canWork) as [Said['severity'], string][]).map(([value, label]) => <label key={value} className="cc-choice"><input type="radio" name="severity" checked={severity === value} onChange={() => setSeverity(value)} />{label}</label>)}</div>
        {errors.severity && <p className="cc-field__error" role="alert">{errors.severity}</p>}
      </fieldset>
      <TextField label="Fecha" type="date" name="occurred_on" max={today} defaultValue={today} error={errors.occurred_on} />
      <PickPhotos opener="Foto del problema" most={5} files={files} disabled={isBusy} onChange={setFiles} />
      {severity === 'critical' && <Alert tone="error">El equipo quedará fuera de servicio y avisaremos al Admin y al gerente.</Alert>}
      <div className="cc-report__send">
        <Link className="cc-btn cc-btn--secondary cc-desktop-action" href={chosen ? `/equipos/${chosen}` : '/equipos'}>Cancelar</Link>
        <Button type="submit" variant="danger" busy={isBusy}>Reportar falla</Button>
      </div>
    </form>
  );
}
