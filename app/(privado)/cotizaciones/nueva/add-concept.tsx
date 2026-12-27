'use client';
import { type FormEvent, useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import type { Line } from '@/core/quotes/domain/draft';
import { centsOf } from '@/core/shared/money';
import { ConceptPicker, type Picked } from '../plantillas/concept-picker';

type Props = { from: 'catalog' | 'new'; taken: string[]; onAdd: (line: Omit<Line, 'id'>) => void; onClose: () => void };

/** One concept more for the quote: from the catalog, or written now and, if the person wants, saved in it. */
export function AddConcept({ from, taken, onAdd, onClose }: Props) {
  if (from === 'new') return <NewConcept onAdd={onAdd} onClose={onClose} />;
  const pick = ({ id, name, category, unit, cost_cents }: Picked) => onAdd({ concept_id: id, name, category, unit, unit_cost_cents: cost_cents, quantity: '1', isManual: true });
  return <ConceptPicker taken={taken} onPick={pick} onClose={onClose} />;
}

function NewConcept({ onAdd, onClose }: Pick<Props, 'onAdd' | 'onClose'>) {
  const { busy, problem, send } = useSend();
  const [wrong, setWrong] = useState<Record<string, string>>({});
  // Sending it again after losing the signal does not create another.
  const [newId] = useState(() => crypto.randomUUID());
  const units = useId();
  const errors: Record<string, string> = { ...problem?.fields, ...wrong };
  const close = () => { if (!busy) onClose(); };
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const [name, category, unit, quantity, cost] = ['name', 'category', 'unit', 'quantity', 'cost'].map((key) => String(form.get(key)).trim()) as [string, string, string, string, string];
    const cost_cents = centsOf(cost);
    const isKept = form.has('keep');
    const missing = {
      ...(!name && { name: 'Escribe este dato.' }), ...(!unit && { unit: 'Escribe la unidad.' }), ...(isKept && !category && { category: 'Escribe la partida para guardarlo en tu catálogo.' }),
      ...(cost_cents === undefined && { cost_cents: 'Escribe el costo con números, por ejemplo 130.00.' }),
    };
    setWrong(missing);
    if (cost_cents === undefined || Object.keys(missing).length > 0) return;
    if (isKept && !(await send('POST', '/api/concepts', { id: newId, name, category, unit, cost_cents }))) return;
    onAdd({ concept_id: isKept ? newId : null, name, category, unit, unit_cost_cents: cost_cents, quantity, isManual: true });
  }
  return (
    <Sheet open side title="Agregar concepto" onClose={close}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {problem && <Alert tone="error">{problem.message}</Alert>}
        <TextField label="Concepto" name="name" maxLength={200} error={errors.name} />
        <TextField label="Partida" name="category" maxLength={100} error={errors.category} />
        <TextField label="Cantidad" name="quantity" inputMode="decimal" defaultValue="1" />
        <TextField label="Unidad" name="unit" maxLength={20} list={units} error={errors.unit} />
        <datalist id={units}>{['m²', 'm³', 'ml', 'pza', 'lote'].map((one) => <option key={one} value={one} />)}</datalist>
        <TextField label="Costo unitario" name="cost" inputMode="decimal" hint="Lo que te cuesta, sin utilidad." error={errors.cost_cents} />
        <label className="cc-check"><input type="checkbox" name="keep" defaultChecked /><span>Guardar en mi catálogo<span className="cc-note cc-block">Para usarlo en otras cotizaciones</span></span></label>
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={close}>Cancelar</Button>
          <Button type="submit" busy={busy}>Agregar</Button>
        </div>
      </form>
    </Sheet>
  );
}
