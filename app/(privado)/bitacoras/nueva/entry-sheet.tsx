'use client';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { type Entry, results } from '@/core/daily-logs/domain/daily-log';
import { type Kind, kinds, percentOf } from '../entry-names';

type Fields = Record<string, string>;
const number = /^\d{1,9}([.,]\d{1,4})?$/;
const amount = (text: string) => text.trim().replace(',', '.');

/** The payload as the server keeps it, so that the same capture is not taken as a change. */
const payloadOf = ({ place = '', progress = '', result }: Fields): Entry['payload'] => ({ progress: progress.trim() ? String(Math.round(Number(amount(progress)) * 100) / 10_000) : null, location: place.trim() || null, result: result! });

const problemsOf = ({ description = '', progress = '' }: Fields): Fields => ({
  ...(description.trim().length < 3 && { description: 'Escribe al menos 3 letras.' }),
  ...(progress.trim() && !(number.test(progress.trim()) && Number(amount(progress)) <= 100) && { progress: 'Escribe un avance de 0 a 100.' }),
});

type Props = { kind: Kind; entry?: Entry; onSave: (entry: Entry) => void; onRemove?: () => void; onClose: () => void };
/** One entry of the log. It stays in the form until the log is saved. */
export function EntrySheet({ kind, entry, onSave, onRemove, onClose }: Props) {
  const [errors, setErrors] = useState<Fields>({});
  const before = entry?.payload ?? {};
  const textOf = (name: string) => (before[name] ?? '') as string;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget)) as Fields;
    const wrong = problemsOf(fields);
    setErrors(wrong);
    if (Object.keys(wrong).length === 0) onSave({ id: entry?.id ?? crypto.randomUUID(), kind, description: fields.description!.trim(), payload: payloadOf(fields) });
  }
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
        <div className="cc-row">
          {onRemove ? <Button variant="secondary" onClick={onRemove}>Quitar</Button> : <Button variant="secondary" onClick={onClose}>Cancelar</Button>}
          <Button type="submit">{entry ? 'Aplicar' : 'Agregar'}</Button>
        </div>
      </form>
    </Sheet>
  );
}
