'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useCompanyChange } from '@/components/navigation/company-change';
import { SignOut } from '@/components/navigation/sign-out';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

type Me = { profile: { name: string } | null; organization: { name: string } | null };
type Entered = Me & { organization: { name: string } };

/** Where a person arrives after entering. Creating the company continues here. */
export function Start() {
  const [me, setMe] = useState<Entered | 'loading' | 'failed'>('loading');
  const [tries, setTries] = useState(0);
  useCompanyChange();
  useEffect(() => {
    fetch('/api/me', { cache: 'no-store' }).then(async (answer) => {
      // A full load forgets what this screen had in memory.
      if (answer.status === 401) window.location.replace('/entrar');
      else if (answer.status === 403) window.location.replace('/empresas'); // the access to this company ended
      else if (!answer.ok) setMe('failed');
      else {
        const found: Me = await answer.json();
        if (found.organization) setMe({ ...found, organization: found.organization });
        else window.location.replace('/empresas');
      }
    }).catch(() => setMe('failed'));
  }, [tries]);
  if (me === 'loading') return <main className="cc-start"><h1>Inicio</h1><p className="cc-loading" role="status">Cargando tu cuenta…</p></main>;
  if (me === 'failed') return (
    <main className="cc-start">
      <h1>Inicio</h1>
      <Alert tone="error">No pudimos cargar tu cuenta. Conéctate a internet e intenta de nuevo.</Alert>
      <Button onClick={() => { setMe('loading'); setTries(tries + 1); }}>Reintentar</Button>
      <SignOut />
    </main>
  );
  return (
    <main className="cc-start">
      <h1>Hola{me.profile && `, ${me.profile.name}`}</h1>
      <p>Entraste a {me.organization.name}.</p>
      <Link className="cc-btn cc-btn--secondary" href="/empresas">Cambiar de empresa</Link>
      <SignOut />
    </main>
  );
}
