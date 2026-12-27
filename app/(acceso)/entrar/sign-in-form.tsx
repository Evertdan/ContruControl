'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { afterEntering, useAccess } from '../use-access';

export function SignInForm() {
  const router = useRouter();
  const { busy, problem, send } = useAccess('sign-in');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (await send(Object.fromEntries(new FormData(event.currentTarget)))) router.push(afterEntering());
  }
  return (
    // Without JavaScript the browser must not write the password in the address.
    <form method="post" noValidate onSubmit={submit} className="cc-access__form">
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <TextField label="Correo" name="email" type="email" autoComplete="email" placeholder="nombre@empresa.com" error={problem?.fields.email} />
      <TextField label="Contraseña" name="password" type="password" autoComplete="current-password" error={problem?.fields.password} />
      <p><Link href="/recuperar" className="cc-access__forgot">Olvidé mi contraseña</Link></p>
      <Button type="submit" busy={busy}>Entrar</Button>
    </form>
  );
}
