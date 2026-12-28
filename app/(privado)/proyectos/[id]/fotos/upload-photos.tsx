'use client';
import { type FormEvent, useState } from 'react';
import { PickPhotos } from '@/components/files/pick-photos';
import { useOffline } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { addToGallery, FileProblem, type Prepared } from '@/lib/offline/photos';

const most = 20;
type Props = { projectId: string; categories: { id: string; name: string }[]; onClose: () => void; onSaved: (count: number) => void };
/** Photos straight to a project. They are kept in the phone first, so it works the same without a signal. */
export function UploadPhotos({ projectId, categories, onClose, onSaved }: Props) {
  const { store, isUnavailable, syncNow } = useOffline();
  const [files, setFiles] = useState<Prepared[]>([]);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!store) return setFailure(isUnavailable ? 'Este navegador no puede guardar tus fotos. Actualízalo, o sal del modo privado.' : 'Espera un momento e intenta de nuevo.');
    if (files.length === 0) return setFailure('Elige al menos una foto.');
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '');
    setBusy(true);
    try {
      await addToGallery(store, projectId, files, { description: text('description'), place: text('place'), budget_category_id: text('category') });
      syncNow();
      onSaved(files.length);
    } catch (error) {
      setFailure(error instanceof FileProblem ? error.message : 'No pudimos guardar las fotos en este dispositivo. Libera espacio e intenta de nuevo.');
      setBusy(false);
    }
  }
  return (
    <Sheet open title="Subir fotos" onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {failure && <Alert tone="error">{failure}</Alert>}
        <PickPhotos most={most} files={files} disabled={busy} onChange={(chosen) => { setFiles(chosen); setFailure(undefined); }} />
        <TextField label="Descripción (opcional)" name="description" maxLength={200} hint={files.length > 1 ? 'La misma para todas estas fotos.' : undefined} />
        <TextField label="Lugar (opcional)" name="place" maxLength={200} />
        {categories.length > 0 && (
          <SelectField label="Partida (opcional)" name="category" defaultValue="">
            <option value="">Sin partida</option>
            {categories.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
          </SelectField>
        )}
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button>
          <Button type="submit" busy={busy}>Subir</Button>
        </div>
      </form>
    </Sheet>
  );
}
