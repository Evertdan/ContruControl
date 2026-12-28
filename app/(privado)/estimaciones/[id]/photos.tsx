'use client';
import { useState } from 'react';
import { PickPhotos } from '@/components/files/pick-photos';
import { useUpload } from '@/components/files/use-upload';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { reaches } from '@/core/shared/permissions';
import type { Prepared } from '@/lib/offline/photos';
import type { Estimate } from '../estimate';

const most = 20;
/** The progress as it was seen. Only a draft takes more: both parties sign what they saw. */
export function Photos({ estimate: { id, status, photos, project_id, created_by }, onChange }: { estimate: Estimate; onChange: () => void }) {
  const { userId, organization } = useMember();
  const [isAdding, setIsAdding] = useState(false);
  const canAdd = status === 'draft' && reaches({ userId, role: organization.role, projectIds: organization.project_ids }, 'estimate.update', { projectId: project_id, createdBy: created_by });
  const ready = photos.filter((one) => one.status === 'ready');
  const left = most - photos.filter((one) => one.status !== 'failed').length;
  if (ready.length === 0 && !canAdd) return null;
  return (
    <section className="cc-card cc-section" aria-labelledby="photos">
      <h2 id="photos">Fotos de avance</h2>
      {ready.length === 0 && <p className="cc-note">Aún no tiene fotos.</p>}
      {ready.length > 0 && (
        <ul className="cc-photos">
          {ready.map((one, place) => (
            <li key={one.id}>
              <a href={`/api/files/${one.id}`} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element -- a private file, already small */}
                <img src={`/api/files/${one.id}?size=thumbnail`} alt={`Foto de avance ${place + 1}`} loading="lazy" />
              </a>
            </li>
          ))}
        </ul>
      )}
      {canAdd && left > 0 && <Button variant="secondary" onClick={() => setIsAdding(true)}>Agregar fotos de avance</Button>}
      {isAdding && <AddPhotos id={id} most={left} onClose={() => { setIsAdding(false); onChange(); }} />}
    </section>
  );
}

function AddPhotos({ id, most: left, onClose }: { id: string; most: number; onClose: () => void }) {
  const { isUploading, uploadProblem, upload } = useUpload();
  /** Each one keeps its id between tries, so none is saved twice. */
  const [files, setFiles] = useState<(Prepared & { id?: string })[]>([]);
  async function save() {
    let pending = files.map((one) => ({ ...one, id: one.id ?? crypto.randomUUID() }));
    setFiles(pending);
    for (const { id: fileId, name, type, bytes, ...taken } of pending) {
      if (!(await upload(fileId, new File([bytes], name, { type }), { estimate_id: id, ...taken }))) return;
      pending = pending.filter((one) => one.id !== fileId);
      setFiles(pending);
    }
    onClose();
  }
  return (
    <Sheet open title="Fotos de avance" onClose={() => { if (!isUploading) onClose(); }}>
      {uploadProblem && <Alert tone="error">{uploadProblem}</Alert>}
      <PickPhotos most={left} files={files} disabled={isUploading} onChange={setFiles} />
      <Button disabled={files.length === 0} busy={isUploading} onClick={() => void save()}>Subir</Button>
    </Sheet>
  );
}
