'use client';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useSend } from '@/components/use-send';
import { AddPhotos, PhotoList } from '../../inventario/photos';
import type { Equipment } from '../equipment';

const readyOf = ({ photos = [] }: Equipment) => photos.filter(({ status }) => status === 'ready');

/** A phone opens with its first photo. A desktop has them with the rest. */
export function Cover({ equipment }: { equipment: Equipment }) {
  const [first] = readyOf(equipment);
  // eslint-disable-next-line @next/next/no-img-element -- a private file, already compressed
  return first ? <div className="cc-only-phone"><img className="cc-tool__photo" src={`/api/files/${first.id}`} alt={`Foto de ${equipment.name}`} loading="lazy" /></div> : null;
}

/** Whoever edits the machine also adds and removes them. */
export function Photos({ equipment, canManage, onChange }: { equipment: Equipment; canManage: boolean; onChange: () => void }) {
  const { id, name, archived_at } = equipment;
  const { busy, problem, send, forget } = useSend();
  const [removing, setRemoving] = useState<string>();
  const ready = readyOf(equipment);
  const canChange = canManage && !archived_at;
  async function remove() {
    const isDone = await send('PATCH', `/api/equipment/${id}`, { removed_photo_id: removing });
    setRemoving(undefined);
    if (isDone) onChange();
  }
  if (ready.length === 0 && !canChange) return null;
  return (
    <section className="cc-card cc-section" aria-label={`Fotos de ${name}`}>
      <h2>Fotos</h2>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <PhotoList photos={ready} label={name} />
      {canChange && (
        <>
          {ready.length > 0 && <div className="cc-row">{ready.map((one, place) => <Button key={one.id} variant="tertiary" onClick={() => { forget(); setRemoving(one.id); }}>Quitar foto {place + 1}</Button>)}</div>}
          <AddPhotos key={ready.length} owner={{ equipment_id: id }} onDone={onChange} />
          <ConfirmDialog open={removing !== undefined} title="Quitar foto" confirm="Quitar" busy={busy} onConfirm={() => void remove()} onClose={() => { if (!busy) setRemoving(undefined); }}>
            La foto dejará de verse en {name}.
          </ConfirmDialog>
        </>
      )}
    </section>
  );
}
