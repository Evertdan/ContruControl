'use client';
import { useRouter } from 'next/navigation';
import type { FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { rememberEmail, useAccess } from '../use-access';

export function RecoverForm() {
  const router = useRouter();
  const { busy, problem, send } = useAccess('recover');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const email = String(new FormData(event.currentTarget).get('email'));
    if (!(await send({ email }))) return;
    rememberEmail(email);
    router.push('/recuperar/codigo');
  }
  return (
    <form method="post" noValidate onSubmit={submit} className="cc-access__form">
      {problem && !problem.fields.email && <Alert tone="error">{problem.message}</Alert>}
      <TextField label="Correo" name="email" type="email" autoComplete="email" placeholder="tu@empresa.com" error={problem?.fields.email} />
      <Button type="submit" busy={busy}>Enviar código</Button>
    </form>
  );
}
