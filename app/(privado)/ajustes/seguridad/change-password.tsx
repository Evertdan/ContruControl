'use client';
import type { FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';

export function ChangePassword({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { busy, problem, send } = useSend();
  const fields = problem?.fields ?? {};
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && (await send('POST', '/api/settings/security/password', Object.fromEntries(new FormData(event.currentTarget))))) onDone();
  }
  return (
    <Sheet open title="Cambiar contraseña" onClose={() => { if (!busy) onClose(); }}>
      <form method="post" className="cc-form" noValidate onSubmit={submit}>
        {problem && Object.keys(fields).length === 0 && <Alert tone="error">{problem.message}</Alert>}
        <TextField label="Contraseña actual" name="current_password" type="password" autoComplete="current-password" error={fields.current_password} />
        <TextField label="Contraseña nueva" name="password" type="password" autoComplete="new-password" hint="Mínimo 8 caracteres, con mayúscula y número." error={fields.password} />
        <p className="cc-note">Se cerrará la sesión en tus otros dispositivos.</p>
        <Button type="submit" busy={busy}>Guardar contraseña</Button>
      </form>
    </Sheet>
  );
}
