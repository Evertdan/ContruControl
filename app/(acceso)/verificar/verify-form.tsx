'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState, useSyncExternalStore } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { CodeField } from '@/components/ui/code-field';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { rememberedEmail, useAccess } from '../use-access';

const never = () => () => {};

export function VerifyForm() {
  const router = useRouter();
  const email = useSyncExternalStore(never, rememberedEmail, () => undefined);
  const verify = useAccess('verify');
  const resend = useAccess('resend');
  const [sent, setSent] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    resend.forget();
    if (!verify.busy && (await verify.send({ email, code: new FormData(event.currentTarget).get('code') }))) router.replace('/inicio');
  }
  async function again() {
    verify.forget();
    if (await resend.send({ email })) setSent(true);
  }
  if (email === '') return <Alert tone="info" action={<Link href="/crear-cuenta">Crear cuenta</Link>}>Crea tu cuenta para recibir un código.</Alert>;
  const problem = resend.problem ?? verify.problem;
  return (
    <form method="post" noValidate onSubmit={submit} className="cc-access__form">
      <span className="cc-access__icon"><Icon name="shield" size={28} /></span>
      <h2>Escribe el código de 6 dígitos</h2>
      <p className="cc-access__sent">Lo enviamos a {email}.</p>
      {problem && !problem.fields.code && <Alert tone="error">{problem.message}</Alert>}
      <CodeField error={verify.problem?.fields.code} />
      <Button type="submit" busy={verify.busy}>Verificar</Button>
      <Button variant="tertiary" busy={resend.busy} onClick={again}>Reenviar código</Button>
      <Sheet open={sent} title="Código reenviado" onClose={() => setSent(false)}>
        <Alert tone="success">Te enviamos otro código a {email}.</Alert>
        <p>Revisa también el correo no deseado. Puedes pedir otro en 60 segundos.</p>
        <Button onClick={() => setSent(false)}>Entendido</Button>
      </Sheet>
    </form>
  );
}
