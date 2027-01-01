'use client';
import Link from 'next/link';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { formatDay } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import { Alert } from '../ui/alert';
import { useMember } from './member';

type Closing = { closesAt: string | null; /** The time to change their mind ended. */ isOver: boolean };
const none: Closing = { closesAt: null, isOver: false };
const Context = createContext<Closing & { tell: (closesAt: string | null) => void }>({ ...none, tell: () => {} });
/** Whether somebody asked to close the company, and `tell` for who changes it. */
export const useClosing = () => useContext(Context);
const read = (closesAt: string | null): Closing => ({ closesAt, isOver: closesAt !== null && Date.parse(closesAt) <= Date.now() });
/** In the time zone of the person, like the rest of the dates that they read. */
export const closingDay = (moment: string) => formatDay(new Date(moment).toLocaleDateString('en-CA'));

/** Knows it for every private screen. A failure says nothing: each screen tells its own. */
export function ClosingProvider({ children }: { children: ReactNode }) {
  const isTold = Boolean(permissions['organization.read'][useMember().organization.role]);
  const [closing, setClosing] = useState(none);
  useEffect(() => {
    if (!isTold) return;
    let isCurrent = true;
    const look = async () => {
      const answer = await fetch('/api/settings/subscription', { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
      if (!answer.ok) return;
      const { closes_at } = await answer.json();
      if (isCurrent) setClosing(read(closes_at ?? null));
    };
    const again = () => void look().catch(() => {});
    again();
    window.addEventListener('online', again);
    return () => { isCurrent = false; window.removeEventListener('online', again); };
  }, [isTold]);
  return <Context value={{ ...closing, tell: (closesAt) => setClosing(read(closesAt)) }}>{children}</Context>;
}

/** Over every screen while the closing is pending. */
export function ClosingNotice() {
  const { closesAt, isOver } = useClosing();
  const canCancel = Boolean(permissions['organization.close'][useMember().organization.role]);
  if (!closesAt) return null;
  return (
    <Alert tone="warning" action={canCancel && <Link href="/ajustes/cuenta">Ver el cierre</Link>}>
      {isOver ? `El plazo para conservar la cuenta terminó el ${closingDay(closesAt)}. Los datos se pueden borrar en cualquier momento.` : `Se pidió cerrar la cuenta de esta empresa. Desde el ${closingDay(closesAt)} se borran todos sus datos.`}
    </Alert>
  );
}
