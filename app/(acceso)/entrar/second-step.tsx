'use client';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { CodeField } from '@/components/ui/code-field';
import { TextField } from '@/components/ui/field';
import { useAccess } from '../use-access';

/** After the password, for who turned on the two steps. */
export function SecondStep({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const { busy, problem, send, forget } = useAccess('second-step');
  const [isLost, setIsLost] = useState(false);
  const fields = problem?.fields ?? {};
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && (await send(Object.fromEntries(new FormData(event.currentTarget))))) onDone();
  }
  return (
    <form method="post" noValidate onSubmit={submit} className="cc-access__form">
      {problem && Object.keys(fields).length === 0 && <Alert tone="error">{problem.message}</Alert>}
      <p className="cc-access__sent">{isLost ? 'Escribe uno de los códigos que guardaste. Cada uno funciona una vez.' : 'Escribe el código que muestra tu aplicación de códigos.'}</p>
      {isLost ? <TextField label="Código de recuperación" name="recovery_code" autoComplete="off" autoCapitalize="none" spellCheck={false} error={fields.recovery_code} /> : <CodeField error={fields.code} />}
      <Button type="submit" busy={busy}>Entrar</Button>
      {isLost && <p className="cc-access__sent">¿Tampoco tienes un código? Pide a otro Admin de tu empresa que quite tus dos pasos en «Equipo y permisos».</p>}
      <Button variant="tertiary" onClick={() => { forget(); setIsLost(!isLost); }}>{isLost ? 'Usar mi aplicación de códigos' : '¿Perdiste tu teléfono?'}</Button>
      <Button variant="tertiary" onClick={onBack}>Volver a la contraseña</Button>
    </form>
  );
}
