'use client';
import { type FormEvent, useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useList } from '@/components/use-list';
import { useSend } from '@/components/use-send';
import { Sections } from '../sections';
import type { Place } from '../stock';

type Warehouse = Place & { version: number };

/** The places that are not a project. The one of a project is born with it, and takes its name. */
export function Warehouses() {
  const [isArchived, setIsArchived] = useState(false);
  const { status, rows, reload, next } = useList<Warehouse>('/api/inventory/locations', { archived: isArchived ? 'true' : '', limit: '100' });
  const { busy, problem, send, forget } = useSend();
  const [editing, setEditing] = useState<Warehouse | 'new'>();
  const warehouses = rows?.filter(({ kind }) => kind === 'warehouse');
  async function archive({ id }: Warehouse) {
    if (await send('POST', `/api/inventory/locations/${id}/${isArchived ? 'unarchive' : 'archive'}`)) reload();
  }
  const add = !isArchived && <Button onClick={() => { forget(); setEditing('new'); }}><Icon name="add" />Agregar bodega</Button>;
  return (
    <Screen title="Inventario" subtitle="Bodegas" needs="warehouse.write" action={add}>
      <Sections />
      <div className="cc-pills" role="group" aria-label="Bodegas">
        {[['En uso', false], ['Archivadas', true]].map(([label, value]) => <button key={String(label)} type="button" className="cc-pill" aria-pressed={isArchived === value} onClick={() => { forget(); setIsArchived(Boolean(value)); }}>{label}</button>)}
      </div>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      {status === undefined && <LoadingList label="Cargando las bodegas" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar las bodegas" onRetry={reload} />}
      {warehouses?.length === 0 && (isArchived ? <Message title="No hay bodegas archivadas" detail="Las que archives aparecen aquí." /> : <Message title="Aún no tienes bodegas" detail="Cada obra ya tiene su lugar. Agrega una bodega si guardas material fuera de ellas." />)}
      {warehouses && warehouses.length > 0 && (
        <ul className="cc-card cc-divided" aria-label="Lista de bodegas">
          {warehouses.map((one) => (
            <li key={one.id} className="cc-split">
              <strong>{one.name}</strong>
              <div className="cc-row">
                {!isArchived && <Button variant="tertiary" aria-label={`Editar ${one.name}`} onClick={() => { forget(); setEditing(one); }}>Editar</Button>}
                <Button variant="tertiary" disabled={busy} aria-label={`${isArchived ? 'Restaurar' : 'Archivar'} ${one.name}`} onClick={() => void archive(one)}>{isArchived ? 'Restaurar' : 'Archivar'}</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <LoadMore {...next} />
      {editing && <Edit warehouse={editing === 'new' ? undefined : editing} onClose={() => setEditing(undefined)} onDone={() => { setEditing(undefined); reload(); }} />}
      <div className="cc-only-phone">{add}</div>
    </Screen>
  );
}

function Edit({ warehouse, onClose, onDone }: { warehouse: Warehouse | undefined; onClose: () => void; onDone: () => void }) {
  const { busy, problem, send } = useSend();
  const [id] = useState(() => warehouse?.id ?? crypto.randomUUID());
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name') ?? '');
    if (await (warehouse ? send('PATCH', `/api/inventory/locations/${id}`, { name, version: warehouse.version }) : send('POST', '/api/inventory/locations', { id, name }))) onDone();
  }
  return (
    <Sheet open title={warehouse ? 'Editar bodega' : 'Agregar bodega'} onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && <Button variant="tertiary" onClick={onDone}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
        <TextField label="Nombre" name="name" maxLength={200} autoComplete="off" defaultValue={warehouse?.name ?? ''} error={problem?.fields.name} />
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button>
          <Button type="submit" busy={busy}>Guardar</Button>
        </div>
      </form>
    </Sheet>
  );
}
