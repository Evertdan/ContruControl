'use client';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { measure } from '@/core/shared/measure';
import { dec, decimalText, formatMxn, mul } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import type { Place, Stock } from '../stock';

export type StepProps = { material: Stock; places: Place[]; onClose: () => void; onDone: () => void };
const reasons = ['Dañado', 'Extraviado', 'Error de captura', 'Otro'] as const;
// A stock can be below zero, and `dec` only reads what is not.
const signed = (text: string) => (text.startsWith('-') ? -dec(text.slice(1)) : dec(text));

/** What was counted by hand. The server keeps the difference with what the movements say. */
export function Count({ material: { id: material_id, unit, places: levels }, places, onClose, onDone }: StepProps) {
  const { busy, problem, send } = useSend();
  // The same while it is open: a lost answer does not count twice.
  const [id] = useState(() => crypto.randomUUID());
  const [place, setPlace] = useState(() => (places.find((one) => levels.some(({ location_id }) => location_id === one.id)) ?? places[0])?.id ?? '');
  const [reason, setReason] = useState<string>();
  const [other, setOther] = useState('');
  const there = levels.find(({ location_id }) => location_id === place)?.quantity ?? '0';
  const [counted, setCounted] = useState('');
  // It only comes for who sees costs.
  const cost = useLoad<{ last_cost_cents?: number }>(`/api/materials/${material_id}`).data?.last_cost_cents;
  const written = numberText(counted.trim());
  const gap = /^\d{1,10}(\.\d{1,4})?$/.test(written) ? signed(written) - signed(there) : 0n;
  const apart = decimalText(gap < 0n ? -gap : gap);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await send('POST', '/api/inventory/movements', { type: 'adjustment', id, material_id, location_id: place, counted_quantity: written, reason: reason === 'Otro' ? other.trim() : (reason ?? '') })) onDone();
  }
  const { fields = {} } = problem ?? {};
  return (
    <Sheet open title="Ajustar existencia" onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {problem && <Alert tone="error">{problem.message}</Alert>}
        <SelectField label="Ubicación" value={place} error={fields.location_id} onChange={(event) => setPlace(event.target.value)}>{places.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</SelectField>
        <p>El sistema dice {measure(there, unit)}. ¿Cuántos contaste?</p>
        <TextField label="Contados" name="counted" inputMode="decimal" autoComplete="off" value={counted} onChange={(event) => setCounted(event.target.value)} error={fields.counted_quantity} />
        <fieldset className="cc-choices">
          <legend>Motivo</legend>
          <div className="cc-options cc-options--two">{reasons.map((one) => <label key={one} className="cc-choice"><input type="radio" name="reason" checked={reason === one} onChange={() => setReason(one)} />{one}</label>)}</div>
          {reason !== 'Otro' && fields.reason && <p className="cc-field__error">Elige un motivo.</p>}
        </fieldset>
        {reason === 'Otro' && <TextField label="¿Qué pasó?" value={other} maxLength={500} error={fields.reason} onChange={(event) => setOther(event.target.value)} />}
        {gap === 0n ? <p className="cc-note">La diferencia queda registrada con tu nombre.</p>
          : <Alert tone="info">La diferencia de {measure(apart, unit)}{cost ? `, ${formatMxn(mul(BigInt(cost), apart))}` : ''}, queda registrada.</Alert>}
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button>
          <Button type="submit" busy={busy}>Ajustar</Button>
        </div>
      </form>
    </Sheet>
  );
}
