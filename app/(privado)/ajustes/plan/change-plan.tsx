'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useSend } from '@/components/use-send';
import { Refused } from './refused';
import { address, hiredFor, isOwed, type Subscription, useDay } from './subscription';

type Props = { one: Subscription; /** Ends the charges, or takes that back. */ kind: 'cancel' | 'keep'; onDone: (now: Subscription) => void; onReload: () => void };
/** Both can be sent again after a lost answer: the second time changes nothing. */
export function ChangePlan({ one, kind, onDone, onReload }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const { busy, problem, send, forget } = useSend();
  const dayOf = useDay();
  const until = one.current_period_ends_at && dayOf(one.current_period_ends_at);
  const isCancel = kind === 'cancel';
  const label = isCancel ? 'Cancelar plan' : 'Conservar mi plan';
  async function confirm() {
    // What is read below: if it would end otherwise, the server refuses it.
    const now = await send<Subscription>(isCancel ? 'POST' : 'DELETE', `${address}/cancel`, isCancel ? { ends: isOwed(one) ? 'now' : 'period_end' } : undefined);
    if (!now) return;
    setIsOpen(false);
    onDone(now);
  }
  function close() {
    setIsOpen(false);
    forget();
  }
  return (
    <>
      <Button variant={isCancel ? 'tertiary' : 'primary'} aria-haspopup="dialog" onClick={() => setIsOpen(true)}>{label}</Button>
      <ConfirmDialog open={isOpen} title={label} confirm={label} cancel="Volver" danger={isCancel} busy={busy} onConfirm={() => void confirm()} onClose={close}>
        {problem && <Refused problem={problem} onReload={() => { close(); onReload(); }} />}
        {!isCancel ? <p>Tu plan sigue después del {until} y se vuelve a cobrar cada mes{hiredFor(one)}. El próximo cobro será ese día.</p>
          : isOwed(one) ? <p>Como hay un cobro pendiente, tu plan termina en este momento y no se intenta cobrar otra vez. Puedes consultar y descargar todo, pero no capturar.</p>
          : <p>Ya no habrá más cobros. Conservas el acceso hasta el {until}. Después puedes consultar y descargar, pero no capturar.</p>}
      </ConfirmDialog>
    </>
  );
}
