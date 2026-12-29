'use client';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { percentOf } from '@/core/estimates/domain/progress';
import type { Open } from './estimate';
import { Amount, type Line, PercentField } from './estimate-concepts';

/** All that is left of a concept, which is what is proposed to charge. */
const whole = ({ id, pending_quantity, quantity }: Open): Line => ({ id, percent: percentOf(pending_quantity, quantity), quantity: pending_quantity });

type Props = { free: Open[]; priced: boolean; amountOf: (line: Line) => number | undefined; onAdd: (line: Line) => void; onClose: () => void };
export function ConceptSheet({ free, priced, amountOf, onAdd, onClose }: Props) {
  const [line, setLine] = useState(() => whole(free[0]!));
  const item = free.find(({ id }) => id === line.id)!;
  const field = <PercentField item={item} line={line} onChange={setLine} />;
  return (
    <Sheet open title="Agregar concepto" side onClose={onClose}>
      <form className="cc-section" onSubmit={(event) => { event.preventDefault(); if (line.quantity) onAdd(line); }} noValidate>
        <SelectField label="Concepto" value={line.id} onChange={({ target }) => setLine(whole(free.find(({ id }) => id === target.value)!))}>
          {free.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </SelectField>
        {priced ? <div className="cc-pair cc-pair--short cc-pair--top">{field}<Amount cents={amountOf(line)} /></div> : field}
        <Alert tone="info">Solo aparecen conceptos con avance por cobrar.</Alert>
        <div className="cc-row"><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit">Agregar</Button></div>
      </form>
    </Sheet>
  );
}
