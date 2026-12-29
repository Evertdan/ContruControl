'use client';
import type { FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextAreaField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';

type Props = { text?: string; busy: boolean; /** About what was written. */ error?: string; problem?: string; onSend: (body: string) => void; onClose: () => void };
/** A clarifying note, sent now or kept in the phone. */
export function NoteSheet({ text, busy, error, problem, onSend, onClose }: Props) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy) onSend(String(new FormData(event.currentTarget).get('body')));
  }
  return (
    <Sheet open title="Nota aclaratoria" onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        <p>Tu nota se agrega al final, con tu nombre y la hora. No cambia lo ya cerrado.</p>
        {problem && <Alert tone="error">{problem}</Alert>}
        <TextAreaField label="Nota" name="body" maxLength={2000} defaultValue={text} hint="No se puede borrar después." error={error} />
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button>
          <Button type="submit" busy={busy}>Agregar</Button>
        </div>
      </form>
    </Sheet>
  );
}
