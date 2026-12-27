'use client';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { useLoad } from '@/components/use-load';

type Project = { id: string; name: string };
type Props = { chosen: Project[]; onChange: (chosen: Project[]) => void; error?: string };

/** The projects that a person will see. What was chosen stays in view while searching for another. */
export function ProjectPicker({ chosen, onChange, error }: Props) {
  const [search, setSearch] = useState('');
  const [isLong, setIsLong] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const { status, data, reload } = useLoad<{ data: Project[]; next_cursor: string | null }>(`/api/projects?status=active&limit=100&q=${encodeURIComponent(search)}`);
  const isChosen = (id: string) => chosen.some((one) => one.id === id);
  const shown = [...chosen, ...(data?.data ?? []).filter(({ id }) => !isChosen(id))];
  const type = (text: string) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { setIsLong(true); setSearch(text.trim()); }, 300);
  };
  return (
    <fieldset className="cc-choices">
      <legend>Obras que verá</legend>
      {(isLong || data?.next_cursor) && <TextField label="Buscar obra" type="search" maxLength={100} onChange={(event) => type(event.target.value)} />}
      {shown.map(({ id, name }) => (
        <label key={id} className="cc-check">
          <input type="checkbox" checked={isChosen(id)} onChange={() => onChange(isChosen(id) ? chosen.filter((one) => one.id !== id) : [...chosen, { id, name }])} />
          <span>{name}</span>
        </label>
      ))}
      {status === undefined && <p className="cc-note" role="status">Cargando las obras…</p>}
      {data && shown.length === 0 && <p className="cc-note">{search ? 'Ninguna obra activa coincide.' : 'Todavía no hay obras activas. Puedes asignarlas después.'}</p>}
      {status !== undefined && !data && <p role="alert">No pudimos cargar las obras. <Button variant="tertiary" onClick={reload}>Reintentar</Button></p>}
      <p className="cc-field__error" aria-live="polite">{error}</p>
    </fieldset>
  );
}
