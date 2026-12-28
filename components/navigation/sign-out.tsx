'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { listDrafts } from '@/lib/offline/drafts';
import { countWaiting } from '@/lib/offline/pending';
import { eraseAccount, LocalStore, type Account } from '@/lib/offline/store';
import { recall, remember } from './remembered';
import { stopRinging } from './this-device';

/** Who is using this phone. Also outside the private screens, where nothing else knows it. */
function thisAccount(): Account | undefined {
  const me = recall();
  return me?.organization ? { userId: me.user_id, organizationId: me.organization.id } : undefined;
}
/** How many captures would be lost, with the quotes that were not saved. A browser that keeps nothing has none. */
async function countLost(account: Account | undefined): Promise<number> {
  if (!account) return 0;
  try {
    const store = await LocalStore.open(account);
    try { return (await countWaiting(store)) + (await listDrafts(account)).length; } finally { store.close(); }
  } catch { return 0; }
}

/** Ends the session and erases what this person had in the phone. If something has not been uploaded, it asks first. */
export function SignOut() {
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  const [lost, setLost] = useState(0);
  async function leave() {
    setState('busy');
    const account = thisAccount();
    const done = await fetch('/api/auth/sign-out', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((answer) => answer.ok, () => false);
    setLost(0);
    if (!done) return setState('failed');
    remember(null); // before erasing: the sync tells by this that nobody lost their access
    // Another person cannot see it anyway, so a phone that does not erase it does not keep the session open.
    if (account) await eraseAccount(account).catch(() => {});
    await stopRinging().catch(() => {}); // the next person must not see the notices of this one
    window.location.replace('/entrar');
  }
  async function ask() {
    setState('busy');
    const waiting = await countLost(thisAccount());
    if (waiting === 0) return leave();
    setState('ready');
    setLost(waiting);
  }
  return (
    <>
      {state === 'failed' && <Alert tone="error">No se pudo cerrar la sesión. Conéctate a internet e intenta de nuevo.</Alert>}
      <Button variant="secondary" busy={state === 'busy'} onClick={() => void ask()}>Cerrar sesión</Button>
      {lost > 0 && (
        <Sheet open title="Cerrar sesión" onClose={() => setLost(0)}>
          <div className="cc-form">
            <Alert tone="warning">{lost === 1 ? 'Tienes 1 registro sin guardar en el servidor. Si sales ahora, se borra de este dispositivo.' : `Tienes ${lost} registros sin guardar en el servidor. Si sales ahora, se borran de este dispositivo.`}</Alert>
            <Link className="cc-btn cc-btn--primary" href="/pendientes" onClick={() => setLost(0)}>Ver pendientes</Link>
            <Button variant="danger" busy={state === 'busy'} onClick={() => void leave()}>Salir y borrar</Button>
            <Button variant="tertiary" onClick={() => setLost(0)}>Cancelar</Button>
          </div>
        </Sheet>
      )}
    </>
  );
}
