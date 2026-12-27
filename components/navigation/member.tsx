'use client';
import { createContext, type ReactNode, useContext, useEffect } from 'react';
import type { Role } from '@/core/shared/permissions';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { useLoad } from '../use-load';
import { SignOut } from './sign-out';

export type Limits = { auto_approve_limit_cents: number; manager_approve_limit_cents: number };
type Organization = { id: string; name: string; role: Role; project_ids: string[]; read_only_since: string | null; limits: Limits };
type Me = { profile: { name: string } | null; organization: Organization | null };
export type Member = { name: string; organization: Organization; /** Reads it again after changing what every screen shows. */ reload: () => void };

const Context = createContext<Member | null>(null);
/** Who is using the screen and in which company. */
export function useMember(): Member {
  const member = useContext(Context);
  if (!member) throw new Error('This screen is not inside MemberProvider');
  return member;
}

/** Only shows the private screens to who can enter them, and leads the rest to what they are missing. */
export function MemberProvider({ children }: { children: ReactNode }) {
  const { status, data, reload } = useLoad<Me>('/api/me');
  const isWithout = status === 403 || data?.organization === null; // the access to this company ended, or there is none
  useEffect(() => { if (isWithout) window.location.replace('/empresas'); }, [isWithout]);
  if (data?.organization) return <Context value={{ name: data.profile?.name ?? '', organization: data.organization, reload }}>{children}</Context>;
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
