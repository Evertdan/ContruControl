'use client';
import { useState } from 'react';
import { PickPhotos } from '@/components/files/pick-photos';
import { useUpload } from '@/components/files/use-upload';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import type { Prepared } from '@/lib/offline/photos';

export type Photo = { id: string; status: 'pending' | 'ready' | 'failed' };

/** What a list shows beside a name: the small copy of its photo, or an icon without one. */
export function Thumb({ photo, icon }: { photo?: string | null | undefined; icon: IconName }) {
  // eslint-disable-next-line @next/next/no-img-element -- a private file, already small
  return photo ? <img className="cc-thumb" src={`/api/files/${photo}?size=thumbnail`} alt="" loading="lazy" /> : <span className="cc-thumb"><Icon name={icon} /></span>;
}

export function PhotoList({ photos, label }: { photos: Photo[]; label: string }) {
  const ready = photos.filter(({ status }) => status === 'ready');
  if (ready.length === 0) return null;
  return (
    <ul className="cc-photos" aria-label="Fotos">
      {ready.map(({ id }, place) => (
        <li key={id}>
          <a href={`/api/files/${id}`} target="_blank" rel="noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element -- a private file, already small */}
            <img src={`/api/files/${id}?size=thumbnail`} alt={`${label}, foto ${place + 1}`} loading="lazy" />
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Photos of something that is already saved. `owner` says of what. */
export function AddPhotos({ owner, onDone }: { owner: object; onDone: () => void }) {
  const { isUploading, uploadProblem, upload } = useUpload();
  /** Each one keeps its id between tries, so none is saved twice. */
  const [files, setFiles] = useState<(Prepared & { id?: string })[]>([]);
  async function save() {
    let pending = files.map((one) => ({ ...one, id: one.id ?? crypto.randomUUID() }));
    setFiles(pending);
    for (const { id, name, type, bytes, ...taken } of pending) {
      if (!(await upload(id, new File([bytes], name, { type }), { ...owner, ...taken }))) return;
      pending = pending.filter((one) => one.id !== id);
      setFiles(pending);
    }
    onDone();
  }
  return (
    <>
      {uploadProblem && <Alert tone="error">{uploadProblem}</Alert>}
      <PickPhotos most={5} files={files} disabled={isUploading} onChange={setFiles} />
      {files.length > 0 && <Button variant="secondary" busy={isUploading} onClick={() => void save()}>Subir fotos</Button>}
    </>
  );
}
