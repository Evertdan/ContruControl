'use client';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextAreaField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';

/** A note after the closing. Its id stays while it is open, so a lost answer does not write it twice. */
export function AddNote({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const { busy, problem, send } = useSend();
  const [noteId] = useState(() => crypto.randomUUID());
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (await send('POST', `/api/daily-logs/${id}/notes`, { id: noteId, body: new FormData(event.currentTarget).get('body') })) onDone();
  }
  return (
    <Sheet open title="Nota aclaratoria" onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        <p>Tu nota se agrega al final, con tu nombre y la hora. No cambia lo ya cerrado.</p>
        {problem && !problem.fields.body && <Alert tone="error">{problem.message}</Alert>}
        <TextAreaField label="Nota" name="body" maxLength={2000} hint="No se puede borrar después." error={problem?.fields.body} />
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button>
          <Button type="submit" busy={busy}>Agregar</Button>
        </div>
      </form>
    </Sheet>
  );
}
