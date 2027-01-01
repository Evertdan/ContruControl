'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useId } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import type { ShortNotice } from '@/core/access/domain/legal';
import { rememberEmail, useAccess } from '../use-access';

export function SignUpForm({ notice }: { notice: ShortNotice }) {
  const router = useRouter();
  const errorId = useId();
  const { busy, problem, send } = useAccess('sign-up');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const { accept_terms, accept_promotions, ...form } = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    if (!(await send({ ...form, accept_terms: accept_terms === 'on', accept_promotions: accept_promotions === 'on' }))) return;
    rememberEmail(form.email!);
    router.push('/verificar');
  }
  const fields = problem?.fields ?? {};
  return (
    <form method="post" noValidate onSubmit={submit} className="cc-access__form">
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <p className="cc-note">{notice.uses}</p>
      <label className="cc-check"><input type="checkbox" name="accept_promotions" /><span>Acepto recibir novedades y promociones. Es opcional.</span></label>
      <p className="cc-note">{notice.limits} Aviso completo: <Link href="/privacidad" target="_blank">{notice.link}</Link>.</p>
      <TextField label="Nombre completo" name="name" autoComplete="name" error={fields.name} />
      <TextField label="Correo" name="email" type="email" autoComplete="email" error={fields.email} />
      <TextField label="Teléfono" name="phone" type="tel" autoComplete="tel-national" error={fields.phone} />
      <TextField label="Contraseña" name="password" type="password" autoComplete="new-password" hint="Mínimo 8 caracteres, con mayúscula y número." error={fields.password} />
      <div className="cc-field">
        <label className="cc-check">
          <input type="checkbox" name="accept_terms" aria-invalid={Boolean(fields.accept_terms)} aria-describedby={errorId} />
          {/* In another tab, so what was written stays. */}
          <span>Acepto los <Link href="/terminos" target="_blank">términos</Link> y el <Link href="/privacidad" target="_blank">aviso de privacidad</Link></span>
        </label>
        <p id={errorId} className="cc-field__error" aria-live="polite">{fields.accept_terms && <><Icon name="warning" />{fields.accept_terms}</>}</p>
      </div>
      <Button type="submit" busy={busy}>Crear cuenta</Button>
    </form>
  );
}
