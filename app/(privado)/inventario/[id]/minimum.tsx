'use client';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { numberText } from '@/core/shared/number';
import type { StepProps } from './count';

/** From how much on it is time to order more, in one place. Empty, that place stops warning. */
export function Minimum({ material: { id, name, unit, places: levels }, places, onClose, onDone }: StepProps) {
  const { busy, problem, send } = useSend();
  const [place, setPlace] = useState(() => (places.find((one) => levels.some(({ location_id }) => location_id === one.id)) ?? places[0])?.id ?? '');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const minimum = numberText(String(new FormData(event.currentTarget).get('minimum') ?? '').trim());
    if (await send('PUT', `/api/materials/${id}/minimums`, { location_id: place, minimum_quantity: minimum || null })) onDone();
  }
  const { fields = {} } = problem ?? {};
  return (
    <Sheet open title={`Mínimo de ${name}`} onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {problem && <Alert tone="error">{problem.message}</Alert>}
        <SelectField label="Ubicación" value={place} error={fields.location_id} onChange={(event) => setPlace(event.target.value)}>{places.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</SelectField>
        <TextField key={place} label={`Avisar cuando queden (${unit})`} name="minimum" inputMode="decimal" autoComplete="off" defaultValue={levels.find(({ location_id }) => location_id === place)?.minimum_quantity ?? ''} hint="Déjalo vacío para no recibir avisos de este lugar." error={fields.minimum_quantity} />
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button>
          <Button type="submit" busy={busy}>Guardar</Button>
        </div>
      </form>
    </Sheet>
  );
}
