'use client';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import type { Place, Stock } from '../stock';

export type StepProps = { material: Stock; places: Place[]; onClose: () => void; onDone: () => void };
const reasons = ['Dañado', 'Extraviado', 'Error de captura', 'Otro'] as const;

/** What was counted by hand. The server keeps the difference with what the movements say. */
export function Count({ material: { id: material_id, name, unit, places: levels }, places, onClose, onDone }: StepProps) {
  const { busy, problem, send } = useSend();
  // The same while it is open: a lost answer does not count twice.
  const [id] = useState(() => crypto.randomUUID());
  const [place, setPlace] = useState(() => (places.find((one) => levels.some(({ location_id }) => location_id === one.id)) ?? places[0])?.id ?? '');
  const [reason, setReason] = useState<string>();
  const [other, setOther] = useState('');
  const there = levels.find(({ location_id }) => location_id === place)?.quantity ?? '0';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const counted_quantity = String(new FormData(event.currentTarget).get('counted') ?? '').trim();
    if (await send('POST', '/api/inventory/movements', { type: 'adjustment', id, material_id, location_id: place, counted_quantity, reason: reason === 'Otro' ? other.trim() : (reason ?? '') })) onDone();
  }
  const { fields = {} } = problem ?? {};
  return (
    <Sheet open title={`Ajustar ${name}`} onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {problem && <Alert tone="error">{problem.message}</Alert>}
        <SelectField label="Ubicación" value={place} error={fields.location_id} onChange={(event) => setPlace(event.target.value)}>{places.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</SelectField>
        <p>El sistema dice {there} {unit}. ¿Cuántos contaste?</p>
        <TextField label="Contados" name="counted" inputMode="decimal" autoComplete="off" error={fields.counted_quantity} />
        <fieldset className="cc-choices">
          <legend>Motivo</legend>
          <div className="cc-options">{reasons.map((one) => <label key={one} className="cc-choice"><input type="radio" name="reason" checked={reason === one} onChange={() => setReason(one)} />{one}</label>)}</div>
          {reason !== 'Otro' && fields.reason && <p className="cc-field__error">Elige un motivo.</p>}
        </fieldset>
        {reason === 'Otro' && <TextField label="¿Qué pasó?" value={other} maxLength={500} error={fields.reason} onChange={(event) => setOther(event.target.value)} />}
        <p className="cc-note">La diferencia queda registrada con tu nombre.</p>
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button>
          <Button type="submit" busy={busy}>Ajustar</Button>
        </div>
      </form>
    </Sheet>
  );
}
