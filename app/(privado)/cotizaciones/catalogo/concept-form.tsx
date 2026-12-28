'use client';
import { type FormEvent, useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { centsOf, formatMxn } from '@/core/shared/money';

export type Concept = Record<'id' | 'name' | 'category' | 'unit' | 'updated_at', string> & { cost_cents: number; version: number; archived_at: string | null };
type Props = { concept?: Concept; categories: string[]; onClose: () => void; onDone: (notice: string) => void; onReload: () => void };

/** Without a concept, it adds a new one. */
export function ConceptForm({ concept, categories, onClose, onDone, onReload }: Props) {
  const { busy, problem, send } = useSend();
  const [wrongCost, setWrongCost] = useState<string>();
  // Sending it again after losing the signal does not create another.
  const [newId] = useState(() => crypto.randomUUID());
  const id = useId();
  const close = () => { if (!busy) onClose(); };
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const { cost, ...written } = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const cost_cents = centsOf(cost!);
    setWrongCost(cost_cents === undefined ? 'Escribe el costo con números, por ejemplo 130.00.' : undefined);
    if (cost_cents === undefined) return;
    const saved = concept
      ? await send<Concept>('PATCH', `/api/concepts/${concept.id}`, { ...written, cost_cents, version: concept.version })
      : await send<Concept>('POST', '/api/concepts', { ...written, cost_cents, id: newId });
    if (saved) onDone(concept ? `Guardamos los cambios de ${saved.name}.` : `Agregamos ${saved.name} al catálogo.`);
  }
  async function archive() {
    if (await send('POST', `/api/concepts/${concept!.id}/${concept!.archived_at ? 'unarchive' : 'archive'}`)) onDone(concept!.archived_at ? `${concept!.name} está otra vez en el catálogo.` : `Archivamos ${concept!.name}. Las cotizaciones que ya lo usan no cambian.`);
  }
  const text = (name: 'name' | 'category' | 'unit') => ({ name, defaultValue: concept?.[name] ?? '', error: problem?.fields[name] });
  return (
    <Sheet open side title={concept ? 'Editar concepto' : 'Nuevo concepto'} onClose={close}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
        <TextField label="Concepto" {...text('name')} />
        <TextField label="Partida" list={`${id}-categories`} {...text('category')} />
        <datalist id={`${id}-categories`}>{categories.map((one) => <option key={one} value={one} />)}</datalist>
        <TextField label="Unidad" list={`${id}-units`} {...text('unit')} />
        <datalist id={`${id}-units`}>{['m²', 'm³', 'ml', 'pza', 'lote'].map((one) => <option key={one} value={one} />)}</datalist>
        <TextField label="Costo unitario" name="cost" inputMode="decimal" hint="Lo que te cuesta, sin utilidad." defaultValue={concept ? formatMxn(BigInt(concept.cost_cents)).slice(1) : ''} error={wrongCost ?? problem?.fields.cost_cents} />
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={close}>Cancelar</Button>
          <Button type="submit" busy={busy}>Guardar</Button>
        </div>
        {concept && <Button variant="tertiary" disabled={busy} onClick={() => void archive()}>{concept.archived_at ? 'Restaurar concepto' : 'Archivar concepto'}</Button>}
      </form>
    </Sheet>
  );
}
