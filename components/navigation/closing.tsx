'use client';
import Link from 'next/link';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { formatDay } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import { Alert } from '../ui/alert';
import { useMember } from './member';

/** What the server says: `erases_at` only comes when the data will really be erased. */
export type Closing = { closes_at: string | null; erases_at: string | null; can_cancel: boolean; must_ask_again: boolean; is_erasing: boolean; /** The files may be gone, even if the erasing was turned off later. */ has_started: boolean };
type Known = { closing: Closing | undefined; /** Why it is not known: 0 without a signal, undefined while it loads. */ status: number | undefined };
const Context = createContext<Known & { reload: () => void; tell: (closing: Closing) => void }>({ closing: undefined, status: undefined, reload: () => {}, tell: () => {} });
/** Whether somebody asked to close the company, and `tell` for who changes it. */
export const useClosing = () => useContext(Context);
/** In the time zone of the person, like the rest of the dates that they read. */
export const closingDay = (moment: string) => formatDay(new Date(moment).toLocaleDateString('en-CA'));

/** Knows it for every private screen. Over the others a failure says nothing; the ones of the closing show it. */
export function ClosingProvider({ children }: { children: ReactNode }) {
  const isTold = Boolean(permissions['organization.read'][useMember().organization.role]);
  const [known, setKnown] = useState<Known>({ closing: undefined, status: undefined });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!isTold) return;
    let isCurrent = true;
    const look = async (): Promise<Known> => {
      const answer = await fetch('/api/account/close', { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
      return { closing: answer.ok ? await answer.json() : undefined, status: answer.status };
    };
    // What was already known stays if the new answer does not arrive.
    const again = () => void look().catch((): Known => ({ closing: undefined, status: 0 })).then((one) => { if (isCurrent) setKnown((before) => (one.closing ? one : { ...one, closing: before.closing })); });
    again();
    window.addEventListener('online', again);
    return () => { isCurrent = false; window.removeEventListener('online', again); };
  }, [isTold, tries]);
  const reload = useCallback(() => { setKnown(({ closing }) => ({ closing, status: undefined })); setTries((count) => count + 1); }, []);
  return <Context value={{ ...known, reload, tell: (closing) => setKnown({ closing, status: 200 }) }}>{children}</Context>;
}

/** For the screens of the closing, under the notice. */
export const hasStarted = 'Puede haber archivos que ya no existen. Ya no se puede agregar ni cambiar nada.';

function describe({ erases_at, can_cancel, must_ask_again, is_erasing, has_started }: Closing): string {
  if (has_started) return 'El borrado de los datos de esta empresa ya empezó y no se puede cancelar.';
  if (!can_cancel) return 'El plazo para cancelar el cierre terminó. Los datos se pueden borrar en cualquier momento.';
  if (is_erasing && must_ask_again) return 'Se pidió cerrar la cuenta de esta empresa, pero no sabemos quién lo pidió. No se borra nada hasta que un Admin lo pida de nuevo.';
  if (!erases_at) return 'Se pidió cerrar la cuenta de esta empresa. Por ahora no se borra nada: conservamos los datos.';
  return `Se pidió cerrar la cuenta de esta empresa. Desde el ${closingDay(erases_at)} se borran todos sus datos.`;
}

/** Over every screen while the closing is pending. */
export function ClosingNotice() {
  const { closing } = useClosing();
  const canCancel = Boolean(permissions['organization.close'][useMember().organization.role]);
  if (!closing?.closes_at) return null;
  return <Alert tone="warning" action={canCancel && <Link href="/ajustes/cuenta">Ver el cierre</Link>}>{describe(closing)}</Alert>;
}
