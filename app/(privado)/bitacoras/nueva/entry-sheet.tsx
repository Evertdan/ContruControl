'use client';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { SelectField, TextAreaField, TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { type Entry, incidentTypes, results } from '@/core/daily-logs/domain/daily-log';
import { numberText } from '@/core/shared/number';
import { type Kind, kinds, percentOf } from '../entry-names';

type Fields = Record<string, string>;
const number = /^\d{1,9}(\.\d{1,4})?$/;
const amount = (text: string) => numberText(text.trim());

/** The payload as the server keeps it, so that the same capture is not taken as a change. */
function payloadOf(kind: Kind, before: Entry['payload'], { place = '', progress = '', result, quantity = '', unit = '', type, resolved, resolution = '' }: Fields): Entry['payload'] {
  if (kind === 'activity') return { progress: progress.trim() ? String(Math.round(Number(amount(progress)) * 100) / 10_000) : null, location: place.trim() || null, result: result! };
  if (kind === 'material') return { quantity: amount(quantity), unit: unit.trim(), material_id: before.material_id ?? null };
  if (kind === 'incident') return { type: type!, resolved: resolved === 'on', resolution: resolved === 'on' ? resolution.trim() || null : null };
  return {};
}

function problemsOf(kind: Kind, { description = '', progress = '', quantity = '', unit = '' }: Fields): Fields {
  return {
    ...(description.trim().length < 3 && { description: 'Escribe al menos 3 letras.' }),
    ...(kind === 'activity' && progress.trim() && !(number.test(amount(progress)) && Number(amount(progress)) <= 100) && { progress: 'Escribe un avance de 0 a 100.' }),
    ...(kind === 'material' && !(number.test(amount(quantity)) && Number(amount(quantity)) > 0) && { quantity: 'Escribe una cantidad mayor a cero.' }),
    ...(kind === 'material' && !unit.trim() && { unit: 'Escribe la unidad.' }),
  };
}

type Props = { kind: Kind; entry?: Entry; onSave: (entry: Entry) => void; onRemove?: () => void; onClose: () => void };
/** One entry of the log. It stays in the form until the log is saved. */
export function EntrySheet({ kind, entry, onSave, onRemove, onClose }: Props) {
  const [errors, setErrors] = useState<Fields>({});
  const [isResolved, setIsResolved] = useState(entry?.payload.resolved === true);
  const before = entry?.payload ?? {};
  const textOf = (name: string) => (before[name] ?? '') as string;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget)) as Fields;
    const wrong = problemsOf(kind, fields);
    setErrors(wrong);
    if (Object.keys(wrong).length === 0) onSave({ id: entry?.id ?? crypto.randomUUID(), kind, description: fields.description!.trim(), payload: payloadOf(kind, before, fields) });
  }
  const [type, setType] = useState(textOf('type') || 'accident');
  const words = { name: 'description', maxLength: 2000, defaultValue: entry?.description, error: errors.description };
  return (
    <Sheet open title={entry ? kinds[kind].edit : kinds[kind].add} onClose={onClose}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {kind === 'activity' && (
          <>
            <TextField label="Actividad" {...words} />
            <div className="cc-pair">
              <TextField label="Lugar" name="place" maxLength={200} defaultValue={textOf('location')} />
              <TextField label="Avance %" name="progress" inputMode="decimal" defaultValue={percentOf(before.progress)} error={errors.progress} />
            </div>
            <fieldset className="cc-choices">
              <legend>Resultado</legend>
              <div className="cc-options">
                {Object.entries(results).map(([value, label]) => <label key={value} className="cc-choice"><input type="radio" name="result" value={value} defaultChecked={value === (before.result ?? 'advanced')} />{label}</label>)}
              </div>
            </fieldset>
          </>
        )}
        {kind === 'material' && (
          <>
            <TextField label="Material" {...words} />
            <div className="cc-pair">
              <TextField label="Cantidad" name="quantity" inputMode="decimal" defaultValue={before.quantity === undefined ? '' : String(Number(before.quantity))} error={errors.quantity} />
              <TextField label="Unidad" name="unit" maxLength={30} defaultValue={textOf('unit')} error={errors.unit} />
            </div>
          </>
        )}
        {kind === 'incident' && (
          <>
            <SelectField label="Tipo de incidente" name="type" value={type} onChange={(event) => setType(event.target.value)}>
              {Object.entries(incidentTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </SelectField>
            <TextAreaField label="Qué pasó" hint={type === 'accident' ? 'Describe lo ocurrido sin detalles médicos.' : undefined} {...words} />
            <label className="cc-choice"><input type="checkbox" name="resolved" checked={isResolved} onChange={(event) => setIsResolved(event.target.checked)} />Ya se resolvió</label>
            {isResolved && <TextAreaField label="Cómo se resolvió (opcional)" name="resolution" maxLength={2000} defaultValue={textOf('resolution')} />}
          </>
        )}
        {kind === 'decision' && <TextAreaField label="Qué se decidió" {...words} />}
        <div className="cc-row">
          {onRemove ? <Button variant="secondary" onClick={onRemove}>Quitar</Button> : <Button variant="secondary" onClick={onClose}>Cancelar</Button>}
          <Button type="submit">{entry ? 'Aplicar' : 'Agregar'}</Button>
        </div>
      </form>
    </Sheet>
  );
}
