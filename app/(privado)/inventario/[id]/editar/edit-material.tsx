'use client';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { TextField } from '@/components/ui/field';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { AddPhotos, type Photo, PhotoList } from '../../photos';

type Material = { id: string; version: number; name: string; unit: string; category: string | null; archived_at: string | null; photos: Photo[] };

export function EditMaterial({ id }: { id: string }) {
  const { status, data: material, reload } = useLoad<Material>(`/api/materials/${id}`);
  return (
    <Screen title="Editar material" subtitle={material?.name} back={`/inventario/${id}`} needs="material.write">
      {status === undefined && !material && <LoadingList label="Cargando el material" />}
      {status === 404 && <Message title="No encontramos este material" detail="Vuelve al inventario para elegir otro." />}
      {status !== undefined && status !== 404 && !material && <LoadProblem status={status} title="No pudimos cargar el material" onRetry={reload} />}
      {material && <Form key={material.version} material={material} onReload={reload} />}
      {material && !material.archived_at && (
        <section className="cc-card cc-section">
          <h2>Fotos</h2>
          <PhotoList photos={material.photos} label={material.name} />
          <AddPhotos key={material.photos.length} owner={{ material_id: id }} onDone={reload} />
        </section>
      )}
    </Screen>
  );
}

function Form({ material: { id, version, name, unit, category, archived_at }, onReload }: { material: Material; onReload: () => void }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  const [isArchiving, setIsArchiving] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && (await send('PATCH', `/api/materials/${id}`, { ...Object.fromEntries(new FormData(event.currentTarget)), version }))) router.push(`/inventario/${id}`);
  }
  async function archive(action: 'archive' | 'unarchive') {
    const done = await send('POST', `/api/materials/${id}/${action}`);
    setIsArchiving(false);
    if (done) onReload();
  }
  if (archived_at) return <Alert tone="info" action={<Button variant="tertiary" busy={busy} onClick={() => void archive('unarchive')}>Restaurar</Button>}>{problem?.message ?? 'Este material está archivado. Su historial se conserva.'}</Alert>;
  return (
    <>
      <form className="cc-form" onSubmit={submit} noValidate>
        {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
        <TextField label="Material" name="name" maxLength={200} defaultValue={name} error={problem?.fields.name} />
        <TextField label="Unidad" name="unit" maxLength={20} defaultValue={unit} error={problem?.fields.unit} />
        <TextField label="Categoría (opcional)" name="category" maxLength={100} defaultValue={category ?? ''} error={problem?.fields.category} />
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={() => setIsArchiving(true)}>Archivar</Button>
          <Button type="submit" busy={busy}>Guardar cambios</Button>
        </div>
      </form>
      <ConfirmDialog open={isArchiving} title="Archivar material" confirm="Archivar" busy={busy} onConfirm={() => void archive('archive')} onClose={() => { if (!busy) setIsArchiving(false); }}>
        Ya no aparecerá al pedir ni al mover material. Su historial se conserva y puedes restaurarlo.
      </ConfirmDialog>
    </>
  );
}
