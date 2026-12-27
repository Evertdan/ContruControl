'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Message } from '@/components/ui/states';
import { Stepper } from '@/components/ui/stepper';
import { costOf, type Draft, type Line, step, totalCost } from '@/core/quotes/domain/draft';
import { formatMxn } from '@/core/shared/money';
import { AddConcept } from './add-concept';

type Props = { draft: Draft; errors: Record<string, string>; onQuantity: (id: string, quantity: string) => void; onAdd: (line: Omit<Line, 'id'>) => void; onRemove: (id: string) => void };

/** Every amount here is a preview of the cost: the server calculates it again when it is saved. */
export function ConceptsStep({ draft, errors, onQuantity, onAdd, onRemove }: Props) {
  const [adding, setAdding] = useState<'catalog' | 'new'>();
  const { lines, template, surface_m2, levels } = draft;
  return (
    <>
      <h2>Conceptos</h2>
      {template && <p className="cc-note">Plantilla {template.name} · {surface_m2 || 0} m² · {levels === '1' ? '1 nivel' : `${levels || 0} niveles`}</p>}
      {lines.length === 0 && <Message title="Aún no hay conceptos" detail="Agrégalos de tu catálogo, escribe uno nuevo o elige una plantilla en los datos de la obra." />}
      {lines.map((line, index) => {
        const cost = costOf(line);
        return (
          <section key={line.id} className="cc-card cc-choices" aria-label={line.name}>
            <div className="cc-member">
              <span className="cc-grow"><strong>{line.name}</strong><span className="cc-note cc-block">Costo {formatMxn(BigInt(line.unit_cost_cents))} / {line.unit}</span></span>
              <strong>{cost === undefined ? '—' : formatMxn(cost)}</strong>
            </div>
            <Stepper label={`Cantidad de ${line.name}`} unit={line.unit} value={line.quantity} error={errors[`items.${index}.quantity`]} onChange={(quantity) => onQuantity(line.id, quantity)} onStep={(direction) => onQuantity(line.id, step(line.quantity, direction, 0))} />
            {errors[`items.${index}.concept_id`] && <p className="cc-field__error" role="alert">{errors[`items.${index}.concept_id`]}</p>}
            {line.isManual && line.rule && <p className="cc-note">Cantidad escrita a mano: no cambia con la superficie ni los niveles.</p>}
            <Button variant="tertiary" aria-label={`Quitar ${line.name}`} onClick={() => onRemove(line.id)}>Quitar</Button>
          </section>
        );
      })}
      <div className="cc-row">
        <Button variant="secondary" onClick={() => setAdding('catalog')}>Desde el catálogo</Button>
        <Button variant="secondary" onClick={() => setAdding('new')}>Concepto nuevo</Button>
      </div>
      {adding && <AddConcept from={adding} taken={lines.flatMap(({ concept_id }) => concept_id ?? [])} onClose={() => setAdding(undefined)} onAdd={(line) => { onAdd(line); setAdding(undefined); }} />}
      {lines.length > 0 && <p className="cc-member" aria-live="polite"><span className="cc-grow">Costo de los conceptos</span><strong>{formatMxn(totalCost(draft))}</strong></p>}
    </>
  );
}
