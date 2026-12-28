'use client';
import Link from 'next/link';
import { useState } from 'react';
import { SignOut } from '@/components/navigation/sign-out';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { forgetInvitation, rememberInvitation } from '../../use-access';

type State = { kind: 'ready' | 'busy' | 'signedOut' } | { kind: 'failed'; message: string; isOther: boolean };
const offline = 'Sin conexión. Conéctate a internet e intenta de nuevo.';
const failed = 'Algo falló de nuestro lado. Inténtalo de nuevo.';

export function Accept({ token }: { token: string }) {
  const [state, setState] = useState<State>({ kind: 'ready' });
  async function accept() {
    setState({ kind: 'busy' });
    try {
      const answer = await fetch(`/api/invitations/${encodeURIComponent(token)}/accept`, { method: 'POST', signal: AbortSignal.timeout(20_000) });
      if (answer.ok) {
        forgetInvitation();
        return window.location.replace('/inicio');
      }
      if (answer.status === 401) {
        rememberInvitation(token);
        return setState({ kind: 'signedOut' });
      }
      const { error } = await answer.json();
      // Who must change accounts comes back here after entering; an invitation that cannot be accepted is not offered again.
      if (answer.status === 403) rememberInvitation(token);
      else if (answer.status < 500) forgetInvitation();
      setState({ kind: 'failed', message: error?.message ?? failed, isOther: answer.status === 403 });
    } catch {
      setState({ kind: 'failed', message: navigator.onLine ? failed : offline, isOther: false });
    }
  }
  if (state.kind === 'signedOut') {
    return (
      <>
        <Alert tone="info">Entra o crea tu cuenta con el correo que recibió la invitación. Después volverás aquí.</Alert>
        <Link className="cc-btn cc-btn--primary" href="/entrar">Entrar</Link>
        <Link className="cc-btn cc-btn--secondary" href="/crear-cuenta">Crear cuenta</Link>
      </>
    );
  }
  return (
    <>
      {state.kind === 'failed' && <Alert tone="error">{state.message}</Alert>}
      <Button busy={state.kind === 'busy'} onClick={accept}>Aceptar invitación</Button>
      {state.kind === 'failed' && (state.isOther ? <SignOut /> : <Link className="cc-btn cc-btn--secondary" href="/inicio">Ir al inicio</Link>)}
    </>
  );
}
