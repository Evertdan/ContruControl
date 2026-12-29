'use client';
import { type FormEvent, useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { centsOf } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import { plainMoney } from './line';

export type Item = { id: string; version: number; budget_category_id: string; name: string; unit: string; quantity: string; unit_cost_cents: number; unit_price_cents: number; total_cost_cents: number };
type Props = { project: string; lines: { id: string; name: string }[]; item?: Item; onClose: () => void; onDone: (notice: string) => void };

/** A concept of the budget. Without `item`, a new one. Its totals are calculated by the server. */
export function ItemForm({ project, lines, item, onClose, onDone }: Props) {
  const { busy, problem, send } = useSend();
  // Sending it again after losing the signal does not create another.
  const [newId] = useState(() => crypto.randomUUID());
  const [isRemoving, setIsRemoving] = useState(false);
  const units = useId();
  const url = `/api/projects/${project}/budget-items`;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const { cost, price, ...written } = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const body = { ...written, quantity: numberText(written.quantity!.trim()), unit_cost_cents: centsOf(cost!) ?? cost, unit_price_cents: centsOf(price!) ?? price };
    const saved = item ? await send('PATCH', `${url}/${item.id}`, { ...body, version: item.version }) : await send('POST', url, { ...body, id: newId });
    if (saved) onDone(item ? `Guardamos los cambios de ${written.name}.` : `Agregamos ${written.name} al presupuesto.`);
  }
  async function remove() {
    if (await send('DELETE', `${url}/${item!.id}?version=${item!.version}`)) onDone(`Quitamos ${item!.name} del presupuesto.`);
  }
  const text = (name: 'name' | 'unit' | 'quantity') => ({ name, defaultValue: item?.[name] ?? '', error: problem?.fields[name] });
  return (
    <Sheet open title={item ? 'Editar concepto' : 'Agregar concepto'} onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {problem && <Alert tone="error">{problem.message}</Alert>}
        <SelectField label="Partida" name="budget_category_id" defaultValue={item?.budget_category_id ?? lines[0]?.id} error={problem?.fields.budget_category_id}>
          {lines.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </SelectField>
        <TextField label="Concepto" maxLength={200} {...text('name')} />
        <div className="cc-row">
          <TextField label="Unidad" maxLength={20} list={units} {...text('unit')} />
          <TextField label="Cantidad" inputMode="decimal" {...text('quantity')} />
        </div>
        <datalist id={units}>{['m²', 'm³', 'ml', 'pza', 'lote'].map((one) => <option key={one} value={one} />)}</datalist>
        <div className="cc-row">
          <TextField label="Costo unitario" name="cost" inputMode="decimal" defaultValue={item ? plainMoney(item.unit_cost_cents) : ''} error={problem?.fields.unit_cost_cents} />
          <TextField label="Precio unitario" name="price" inputMode="decimal" defaultValue={item ? plainMoney(item.unit_price_cents) : ''} error={problem?.fields.unit_price_cents} />
        </div>
        <p className="cc-note">Sin IVA. El precio es el que se usa en las estimaciones.</p>
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button>
          <Button type="submit" busy={busy}>Guardar</Button>
        </div>
        {item && (isRemoving
          ? <Button variant="danger" disabled={busy} onClick={() => void remove()}>Sí, quitarlo</Button>
          : <Button variant="tertiary" disabled={busy} onClick={() => setIsRemoving(true)}>Quitar concepto</Button>)}
      </form>
    </Sheet>
  );
}
