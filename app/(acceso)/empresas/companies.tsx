'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { openCompany } from '@/components/navigation/company-change';
import { roleNames } from '@/components/navigation/modules';
import { SignOut } from '@/components/navigation/sign-out';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import type { Role } from '@/core/shared/permissions';
import { eraseEnded } from '@/lib/offline/store';
import { AccessPage } from '../access-page';
import { goToSignIn } from '@/components/navigation/remembered';

type Company = { id: string; name: string; role: Role; active_projects: number; current: boolean };
type Mine = { user_id: string; name: string | null; items: Company[] };
const projects = (count: number) => (count === 1 ? '1 obra activa' : `${count} obras activas`);

export function Companies() {
  const [mine, setMine] = useState<Mine | 'loading' | 'failed'>('loading');
  const [entering, setEntering] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [tries, setTries] = useState(0);
  const enter = useCallback(async (id: string) => {
    setEntering(id);
    setProblem(undefined);
    const status = await fetch(`/api/organizations/${id}/enter`, { method: 'POST', signal: AbortSignal.timeout(20_000) }).then((answer) => answer.status, () => 0);
    if (status === 200) return openCompany(id);
    if (status === 401) return goToSignIn();
    setEntering(undefined);
    setProblem(status === 404 ? 'Ya no tienes acceso a esta empresa.' : 'No pudimos abrir la empresa. Conéctate a internet e intenta de nuevo.');
  }, []);
  useEffect(() => {
    fetch('/api/organizations', { cache: 'no-store' }).then(async (answer) => {
      if (answer.status === 401) return goToSignIn();
      if (!answer.ok) return setMine('failed');
      const found: Mine = await answer.json();
      // Whoever lost an access arrives here, and what this phone kept of that company goes. A browser that cannot do it goes on.
      await eraseEnded(found.user_id, found.items.map(({ id }) => id)).catch(() => {});
      setMine(found);
      // With only one there is nothing to choose, unless the person came here from it.
      const [only, ...others] = found.items;
      if (only && !others.length && !only.current) await enter(only.id);
    }).catch(() => setMine('failed'));
  }, [tries, enter]);
  if (mine === 'loading') return <AccessPage title="Elige una empresa"><p role="status">Cargando tus empresas…</p></AccessPage>;
  if (mine === 'failed') return (
    <AccessPage title="Elige una empresa">
      <Alert tone="error">No pudimos cargar tus empresas. Conéctate a internet e intenta de nuevo.</Alert>
      <Button onClick={() => { setMine('loading'); setTries(tries + 1); }}>Reintentar</Button>
      <SignOut />
    </AccessPage>
  );
  const { name, items } = mine;
  return (
    <AccessPage title="Elige una empresa" note={name ? `Entraste como ${name}.` : undefined}>
      {problem && <Alert tone="error">{problem}</Alert>}
      {items.length ? (
        <ul className="cc-links">
          {items.map((company) => (
            <li key={company.id}>
              <button type="button" disabled={Boolean(entering)} aria-busy={entering === company.id} aria-current={company.current || undefined} onClick={() => (company.current ? window.location.replace('/inicio') : enter(company.id))}>
                <span className={`cc-list__icon ${company.current ? 'cc-tone--dark' : 'cc-tone--neutral'}`}><Icon name="building" size={24} /></span>
                <span><strong>{company.name}</strong><span className="cc-note">{roleNames[company.role]} · {projects(company.active_projects)}{company.current && ' · Abierta'}</span></span>
                <Icon name="chevron" />
              </button>
            </li>
          ))}
        </ul>
      ) : <p>Tu cuenta todavía no tiene una empresa.</p>}
      <Link className="cc-btn cc-btn--secondary" href="/crear-empresa"><Icon name="add" />{items.length ? 'Crear otra empresa' : 'Crear mi empresa'}</Link>
      <SignOut />
    </AccessPage>
  );
}
