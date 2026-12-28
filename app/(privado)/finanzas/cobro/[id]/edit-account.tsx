'use client';
import type { FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import type { Account } from '../account';

/** Its text and its date. Another amount is another account. */
export function EditAccount({ account: { id, version, description, due_date }, onClose, onDone }: { account: Account; onClose: () => void; onDone: () => void }) {
  const { busy, problem, send } = useSend();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && (await send('PATCH', `/api/receivables/${id}`, { version, ...Object.fromEntries(new FormData(event.currentTarget)) }))) onDone();
  }
  return (
    <Sheet open title="Editar cuenta" onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && <Button variant="tertiary" onClick={onDone}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
        <TextField label="Descripción" name="description" maxLength={500} defaultValue={description} error={problem?.fields.description} />
        <TextField label="Vence" type="date" name="due_date" defaultValue={due_date} error={problem?.fields.due_date} />
        <p className="cc-note">El monto no cambia: para otro monto, cancela esta cuenta y crea una nueva.</p>
        <Button type="submit" busy={busy}>Guardar</Button>
      </form>
    </Sheet>
  );
}
