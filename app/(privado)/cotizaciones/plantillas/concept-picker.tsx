'use client';
import { useState } from 'react';
import { TextField } from '@/components/ui/field';
import { LoadMore } from '@/components/ui/load-more';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useList, useSettled } from '@/components/use-list';
import type { Concept } from '../catalogo/concept-form';

export type Picked = Concept;

/** One concept of the catalog, without the ones that are already there. */
export function ConceptPicker({ taken, onPick, onClose }: { taken: string[]; onPick: (concept: Picked) => void; onClose: () => void }) {
  const [search, setSearch] = useState('');
  const { status, rows, reload, next } = useList<Picked>('/api/concepts', { q: useSettled(search.trim()) }, { type: 'concept', text: ({ name, category }) => `${name} ${category}` });
  const free = rows?.filter(({ id }) => !taken.includes(id));
  return (
    <Sheet open side title="Agregar concepto" onClose={onClose}>
      <TextField label="Buscar en tu catálogo" type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
      {status === undefined && <LoadingList label="Cargando tu catálogo" />}
      {status !== undefined && !free && <LoadProblem status={status} title="No pudimos cargar tu catálogo" onRetry={reload} />}
      {free?.length === 0 && !next.isLeft && <Message title="No hay más conceptos" detail="Agrega en el catálogo el que te falte." />}
      {free && free.length > 0 && (
        <ul className="cc-links" aria-label="Conceptos">
          {free.map((one) => <li key={one.id} className="cc-member"><button type="button" className="cc-link" onClick={() => onPick(one)}>{one.name}<span className="cc-note cc-block">{one.category} · {one.unit}</span></button></li>)}
        </ul>
      )}
      <LoadMore {...next} />
    </Sheet>
  );
}
