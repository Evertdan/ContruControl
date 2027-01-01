'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useSend } from '@/components/use-send';
import { money } from '../../finanzas/movement-status';
import { Consent } from './hire';
import { isRefused, Refused } from './refused';
import { address, isOwed, type Subscription, useDay } from './subscription';

type Props = { one: Subscription; /** Ends the charges, or takes that back. */ kind: 'cancel' | 'keep'; onDone: (now: Subscription) => void; onReload: () => void };
/** Both can be sent again after a lost answer: the second time changes nothing. */
export function ChangePlan({ one, kind, onDone, onReload }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const { busy, problem, send, forget } = useSend();
  const dayOf = useDay();
  const [id, setId] = useState(() => crypto.randomUUID()); // the same after a lost answer
  const [accepted, setAccepted] = useState<string>();
  const [isMissing, setIsMissing] = useState(false);
  const { keep } = one;
  const isAccepted = accepted !== undefined && accepted === keep?.consent_text;
  const until = one.current_period_ends_at && dayOf(one.current_period_ends_at);
  const isCancel = kind === 'cancel';
  const label = isCancel ? 'Cancelar plan' : 'Conservar mi plan';
  async function confirm() {
    if (!isCancel) setIsMissing(!isAccepted);
    if (!isCancel && !isAccepted) return;
    const next = isRefused(problem) ? crypto.randomUUID() : id;
    setId(next);
    // What is read below: if something else would happen, the server refuses it.
    const now = await send<Subscription>(isCancel ? 'POST' : 'DELETE', `${address}/cancel`, isCancel ? { ends: isOwed(one) ? 'now' : 'period_end' } : { id: next, total_cents: keep!.total_cents, next_charge_at: keep!.next_charge_at, accepts_charges: true });
    if (!now) return;
    setIsOpen(false);
    onDone(now);
  }
  function close() {
    setIsOpen(false);
    setAccepted(undefined);
    setIsMissing(false);
    forget();
  }
  return (
    <>
      <Button variant={isCancel ? 'tertiary' : 'primary'} aria-haspopup="dialog" onClick={() => setIsOpen(true)}>{label}</Button>
      <ConfirmDialog open={isOpen} title={label} confirm={label} cancel="Volver" danger={isCancel} busy={busy} onConfirm={() => void confirm()} onClose={close}>
        {problem && <Refused problem={problem} onReload={() => { close(); onReload(); }} />}
        {!isCancel ? keep && (
          <>
            <dl className="cc-facts">
              <div><dt>Próximo cobro</dt><dd>{dayOf(keep.next_charge_at)}</dd></div>
              <div><dt>Plan</dt><dd>{one.plans.find((plan) => plan.id === keep.plan)?.name}</dd></div>
              <div className="cc-facts__total"><dt>Total, IVA incluido</dt><dd>{money(keep.total_cents)}</dd></div>
            </dl>
            <p>Después se cobra lo mismo cada mes.</p>
            <Consent text={keep.consent_text} isAccepted={isAccepted} missing={isMissing ? 'Para conservar tu plan, autoriza el cobro.' : undefined} onChange={setAccepted} />
          </>
        )
          : isOwed(one) ? <p>Como hay un cobro pendiente, tu plan termina en este momento y no se intenta cobrar otra vez. Puedes consultar y descargar todo, pero no capturar.</p>
          : <p>Ya no habrá más cobros. Conservas el acceso hasta el {until}. Después puedes consultar y descargar, pero no capturar.</p>}
      </ConfirmDialog>
    </>
  );
}
