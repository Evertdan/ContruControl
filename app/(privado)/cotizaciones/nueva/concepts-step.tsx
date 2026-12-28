'use client';
import { Message } from '@/components/ui/states';
import { Stepper } from '@/components/ui/stepper';
import { costOf, type Draft, step, totalCost } from '@/core/quotes/domain/draft';
import { formatMxn } from '@/core/shared/money';

type Props = { draft: Draft; errors: Record<string, string>; onQuantity: (id: string, quantity: string) => void };

/** Every amount here is a preview of the cost: the server calculates it again when it is saved. */
export function ConceptsStep({ draft, errors, onQuantity }: Props) {
  const { lines, template, surface_m2, levels } = draft;
  return (
    <>
      <h2>Conceptos</h2>
      {template && <p className="cc-note">Plantilla {template.name} · {surface_m2 || 0} m² · {levels || 0} niveles</p>}
      {lines.length === 0 && <Message title="Aún no hay conceptos" detail="Elige una plantilla en el paso anterior o guarda el borrador y sigue después." />}
      {lines.map((line, index) => {
        const cost = costOf(line);
        return (
          <section key={line.id} className="cc-card cc-choices" aria-label={line.name}>
            <div className="cc-member">
              <span className="cc-grow"><strong>{line.name}</strong><span className="cc-note cc-block">Costo {formatMxn(BigInt(line.unit_cost_cents))} / {line.unit}</span></span>
              <strong>{cost === undefined ? '—' : formatMxn(cost)}</strong>
            </div>
            <Stepper label={`Cantidad de ${line.name}`} unit={line.unit} value={line.quantity} error={errors[`items.${index}.quantity`]} onChange={(quantity) => onQuantity(line.id, quantity)} onStep={(direction) => onQuantity(line.id, step(line.quantity, direction, 0))} />
            {line.isManual && line.rule && <p className="cc-note">Cantidad escrita a mano: no cambia con la superficie ni los niveles.</p>}
          </section>
        );
      })}
      {lines.length > 0 && <p className="cc-member" aria-live="polite"><span className="cc-grow">Costo de los conceptos</span><strong>{formatMxn(totalCost(draft))}</strong></p>}
    </>
  );
}
