'use client';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { DataTable } from '@/components/ui/table';
import { percentOf, quantityOf } from '@/core/estimates/domain/progress';
import { measure } from '@/core/shared/measure';
import { money, type Open } from './estimate';

export type Line = { id: string; percent: string; /** Nothing while the percentage is wrong. */ quantity: string | undefined };

type PercentProps = { item: Open; line: Line; label?: string; problem?: string | undefined; onChange: (line: Line) => void };
export function PercentField({ item, line: { id, percent, quantity }, label = 'Avance a cobrar %', problem, onChange }: PercentProps) {
  const left = percentOf(item.pending_quantity, item.quantity);
  return (
    <TextField
      label={label} inputMode="decimal" autoComplete="off" value={percent} error={problem ?? (quantity ? undefined : `Escribe un avance mayor a 0 y de hasta ${left}%.`)}
      hint={quantity && `Son ${quantity} de ${measure(item.quantity, item.unit)}. Quedan ${left}% por estimar.`} onChange={({ target }) => onChange({ id, percent: target.value, quantity: quantityOf(target.value, item) })}
    />
  );
}

/** Calculated from the percentage, never typed. */
export function Amount({ cents }: { cents: number | undefined }) {
  return <dl className="cc-calculated"><dt>Importe</dt><dd>{cents === undefined ? '—' : money(cents)}</dd></dl>;
}

type Props = { lines: Line[]; find: (id: string) => Open; problems: Record<string, string>; /** A resident receives no prices. */ priced: boolean; amountOf: (line: Line) => number | undefined; onChange: (line: Line) => void; onRemove: (line: Line) => void };

export function ConceptCards({ lines, find, problems, priced, amountOf, onChange, onRemove }: Props) {
  return lines.map((line, place) => {
    const item = find(line.id);
    const field = <PercentField item={item} line={line} problem={problems[`items.${place}.quantity`]} onChange={onChange} />;
    return (
      <section key={line.id} className="cc-card cc-section" aria-label={item.name}>
        <div className="cc-split"><h3>{item.name}</h3><Button variant="tertiary" aria-label={`Quitar ${item.name}`} onClick={() => onRemove(line)}>Quitar</Button></div>
        {priced ? <div className="cc-pair cc-pair--short cc-pair--top">{field}<Amount cents={amountOf(line)} /></div> : field}
      </section>
    );
  });
}

export function ConceptTable({ lines, find, problems, priced, amountOf, onChange, onRemove, total }: Props & { total: number | undefined }) {
  return (
    <DataTable
      caption="Trabajo ejecutado" rows={lines} rowKey={({ id }) => id} empty={<p className="cc-note">Aún no hay conceptos.</p>}
      columns={[
        { key: 'name', header: 'Concepto', total: priced ? 'Total' : undefined, cell: ({ id }) => <strong>{find(id).name}</strong> },
        ...(priced ? [{ key: 'contract', header: 'Contratado', numeric: true, cell: ({ id }: Line) => money(find(id).total_price_cents) }] : []),
        { key: 'percent', header: 'Avance a cobrar %', cell: (line) => <div className="cc-unlabeled"><PercentField item={find(line.id)} line={line} label={`Avance de ${find(line.id).name}`} problem={problems[`items.${lines.indexOf(line)}.quantity`]} onChange={onChange} /></div> },
        ...(priced ? [{ key: 'amount', header: 'Importe', numeric: true, total: total === undefined ? '—' : money(total), cell: (line: Line) => { const cents = amountOf(line); return cents === undefined ? '—' : money(cents); } }] : []),
        { key: 'remove', header: 'Quitar', cell: (line) => <Button variant="icon" aria-label={`Quitar ${find(line.id).name}`} onClick={() => onRemove(line)}><Icon name="close" /></Button> },
      ]}
    />
  );
}
