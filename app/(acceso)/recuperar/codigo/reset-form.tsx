'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { CodeField } from '@/components/ui/code-field';
import { TextField } from '@/components/ui/field';
import { useAccess, useRememberedEmail } from '../../use-access';

export function ResetForm() {
  const router = useRouter();
  const email = useRememberedEmail();
  const { busy, problem, send, forget } = useAccess('reset');
  const [different, setDifferent] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    forget();
    const { code, password, again } = Object.fromEntries(new FormData(event.currentTarget));
    setDifferent(password !== again);
    if (password === again && (await send({ email, code, password }))) router.push('/entrar?aviso=contrasena');
  }
  const another = <Link href="/recuperar">Pedir otro código</Link>;
  if (email === '') return <Alert tone="info" action={another}>Pide un código para crear otra contraseña.</Alert>;
  const fields = problem?.fields ?? {};
  return (
    <form method="post" noValidate onSubmit={submit} className="cc-access__form">
      <p className="cc-access__sent">Si {email} tiene una cuenta, le llegó un código. Escríbelo aquí.</p>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <CodeField error={fields.code} />
      <TextField label="Contraseña nueva" name="password" type="password" autoComplete="new-password" hint="Mínimo 8 caracteres, con mayúscula y número." error={fields.password} />
      <TextField label="Repite la contraseña" name="again" type="password" autoComplete="new-password" error={different ? 'Las contraseñas no son iguales.' : undefined} />
      <Button type="submit" busy={busy}>Guardar contraseña</Button>
      <p className="cc-access__other">{another}</p>
    </form>
  );
}
