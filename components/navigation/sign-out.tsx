'use client';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

export function SignOut() {
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  async function leave() {
    setState('busy');
    const done = await fetch('/api/auth/sign-out', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((answer) => answer.ok, () => false);
    if (done) window.location.replace('/entrar');
    else setState('failed');
  }
  return (
    <>
      {state === 'failed' && <Alert tone="error">No se pudo cerrar la sesión. Conéctate a internet e intenta de nuevo.</Alert>}
      <Button variant="secondary" busy={state === 'busy'} onClick={leave}>Cerrar sesión</Button>
    </>
  );
}
