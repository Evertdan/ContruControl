'use client';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import type { Role } from '@/core/shared/permissions';
// It listens from any screen: the browser offers the installation only once.
import '../install-offer';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { useLoad } from '../use-load';
import { askStart, forgetStart } from './ahead';
import { type Me, offlinePages, recall, remember } from './remembered';
import { SignOut } from './sign-out';

export type Limits = { auto_approve_limit_cents: number; manager_approve_limit_cents: number };
export type Organization = { id: string; name: string; role: Role; project_ids: string[]; read_only_since: string | null; /** Missing in what a phone kept before it was sent. */ timezone?: string; limits: Limits };
export type Member = { name: string; organization: Organization; userId: string; /** What is shown is what the phone remembers. */ isOffline: boolean; /** Reads it again after changing what every screen shows. */ reload: () => void };

const Context = createContext<Member | null>(null);
/** Who is using the screen and in which company. */
export function useMember(): Member {
  const member = useContext(Context);
  if (!member) throw new Error('This screen is not inside MemberProvider');
  return member;
}

/** Only shows the private screens to who can enter them, and leads the rest to what they are missing. */
export function MemberProvider({ children }: { children: ReactNode }) {
  const { status, data, reload: readAgain } = useLoad<Me>('/api/me');
  // The start does not wait for this answer to ask for its data, only to draw them.
  useEffect(() => { if (window.location.pathname === '/inicio') askStart(); return forgetStart; }, []);
  // That serves only if the first answer confirms who entered, never for a later try.
  useEffect(() => { if (status !== undefined && !data?.organization) forgetStart(); }, [status, data]);
  const reload = useCallback(() => { forgetStart(); readAgain(); }, [readAgain]);
  const isWithout = status === 403 || data?.organization === null; // the access to this company ended, or there is none
  const [kept, setKept] = useState<Me | null>();
  // Without a signal the screens open with who used them last here. The server still decides each thing they do.
  if (kept === undefined && (status === 0 || (status ?? 0) >= 500)) setKept(recall());
  useEffect(() => {
    if (data || status === 401 || status === 403) remember(data?.organization ? data : null);
    if (data?.organization) void navigator.serviceWorker?.ready.then(({ active }) => active?.postMessage({ keep: offlinePages }));
    if (isWithout) window.location.replace('/empresas');
  }, [data, status, isWithout]);
  useEffect(() => {
    window.addEventListener('online', reload);
    return () => window.removeEventListener('online', reload);
  }, [reload]);
  const me = data ?? (status === 401 || status === 403 ? undefined : kept);
  if (me?.organization) return <Context value={{ name: me.profile?.name ?? '', organization: me.organization, userId: me.user_id, isOffline: !data, reload }}>{children}</Context>;
  return (
    <main className="cc-start">
      <h1>ContruControl</h1>
      {status === undefined || status === 401 || isWithout ? <p className="cc-loading" role="status">Cargando tu cuenta…</p> : (
        <>
          <Alert tone="error">No pudimos cargar tu cuenta. Conéctate a internet e intenta de nuevo.</Alert>
          <Button onClick={reload}>Reintentar</Button>
          <SignOut />
        </>
      )}
    </main>
  );
}
