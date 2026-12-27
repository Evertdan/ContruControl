'use client';
import { useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { useSend } from '@/components/use-send';

/** It is saved on its own, as soon as it is chosen: what is written in the form stays. */
export function Photo({ hasPhoto }: { hasPhoto: boolean }) {
  const id = useId();
  const { busy, problem, send } = useSend();
  // The address is always the same, so each visit and each change ask for it again.
  const [shown, setShown] = useState(() => ({ hasPhoto, turn: Date.now() }));
  async function save(method: 'PUT' | 'DELETE', image?: File) {
    const saved = await send<{ has_photo: boolean }>(method, '/api/settings/profile/photo', image);
    if (saved) setShown(({ turn }) => ({ hasPhoto: saved.has_photo, turn: turn + 1 }));
  }
  return (
    <section className="cc-card" aria-label="Foto">
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <div className="cc-logo">
        <span className="cc-logo__box cc-logo__box--round">
          {/* eslint-disable-next-line @next/next/no-img-element -- a private image */}
          {shown.hasPhoto ? <img src={`/api/settings/profile/photo?${shown.turn}`} alt="Tu foto" /> : <Icon name="user" size={32} />}
        </span>
        <input id={id} type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={({ target }) => { const image = target.files?.[0]; target.value = ''; if (image) void save('PUT', image); }} />
        <label htmlFor={id} className="cc-btn cc-btn--secondary">{busy ? 'Guardando…' : shown.hasPhoto ? 'Cambiar foto' : 'Subir foto'}</label>
        {shown.hasPhoto && <Button variant="tertiary" disabled={busy} onClick={() => save('DELETE')}>Quitar foto</Button>}
      </div>
    </section>
  );
}
