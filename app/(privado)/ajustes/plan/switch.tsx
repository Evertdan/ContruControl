'use client';
import { type FormEvent, type ReactNode, useState } from 'react';
import { createPortal } from 'react-dom';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { money } from '../../finanzas/movement-status';
import { Consent, overflowOf, seePlan } from './hire';
import { isRefused, Refused } from './refused';
import { address, monthly, type Offer, offerOf, type Price, type Subscription, useDay } from './subscription';

/** What the server says that the change costs: docs/05. */
export type Quote = Price & { plan: string; name: string; /** Null is at once. */ starts_at: string | null; due: Price; days_left: number; next_charge_at: string; consent_text: string };
const change = `${address}/change`;
type Props = { one: Subscription; offer: Offer; /** Where the action goes on a phone. */ footer?: HTMLElement | null; cancel: ReactNode; onDone: (now: Subscription) => void };

/** Another plan for who already has one: what is charged today and then each month, as the server will charge it. */
export function Switch({ one, offer, footer, cancel, onDone }: Props) {
  const { status, data: quote, reload } = useLoad<Quote>(`${change}?plan=${offer.id}`);
  const { busy, problem, send, forget } = useSend();
  const dayOf = useDay();
  const [id, setId] = useState(() => crypto.randomUUID()); // the same after a lost answer, so it charges once
  const [accepted, setAccepted] = useState<string>();
  const [isMissing, setIsMissing] = useState(false);
  if (!quote) {
    if (status === undefined) return <LoadingList label="Calculando el cambio" />;
    if (status === 409) return <Message title="No se puede cambiar a este plan" detail="Tu plan cambió o se está renovando. Revísalo e intenta de nuevo en unos minutos." action={seePlan} />;
    return <LoadProblem status={status} title="No pudimos calcular el cambio" onRetry={reload} />;
  }
  const { due, days_left, starts_at, next_charge_at, consent_text, total_cents } = quote;
  const isAccepted = accepted === consent_text;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setIsMissing(!isAccepted);
    if (!isAccepted) return;
    const next = isRefused(problem) ? crypto.randomUUID() : id;
    setId(next);
    const now = await send<Subscription>('POST', change, { id: next, plan: offer.id, due_cents: due.total_cents, total_cents, next_charge_at, accepts_charges: true });
    if (now) onDone(now);
  }
  const isCharged = due.total_cents > 0;
  const shown = isCharged ? due : quote;
  const over = overflowOf(one, offer);
  const go = <Button type="submit" form="switch" busy={busy}>{isCharged ? 'Pagar y cambiar de plan' : offer.id === one.plan ? 'Seguir con este plan' : 'Cambiar de plan'}</Button>;
  return (
    <form id="switch" className="cc-form" onSubmit={submit} noValidate>
      {problem && <Refused problem={problem} onReload={() => { forget(); setId(crypto.randomUUID()); reload(); }} />}
      <dl className="cc-card cc-facts">
        <div><dt>{isCharged ? `Diferencia por ${days_left === 1 ? '1 día' : `${days_left} días`}` : `Plan ${offer.name}`}</dt><dd>{money(shown.subtotal_cents)}</dd></div>
        <div><dt>IVA 16%</dt><dd>{money(shown.tax_cents)}</dd></div>
        <div className="cc-facts__total"><dt>{isCharged ? 'Se cobra hoy' : 'Total al mes'}</dt><dd>{money(shown.total_cents)}</dd></div>
      </dl>
      {isCharged && <p>El plan cambia al confirmarse el pago, con la tarjeta que ya usas. Desde el {dayOf(next_charge_at)} se cobran {monthly(quote)}, cada mes.</p>}
      {!isCharged && <p>Hoy no se cobra nada. {starts_at ? `Sigues con ${offerOf(one)?.name} hasta el ${dayOf(starts_at)}. Ese día empieza ${offer.name} y se hace el siguiente cobro. No se devuelve nada de lo pagado.` : `El siguiente cobro se hace el ${dayOf(next_charge_at)}.`}</p>}
      {over && <Alert tone="warning">Este plan incluye {over}. Lo que ya tienes sigue igual, pero no podrás agregar más.</Alert>}
      <Consent text={consent_text} isAccepted={isAccepted} missing={isMissing ? 'Para cambiar de plan, autoriza el cobro.' : undefined} onChange={setAccepted} />
      <div className="cc-only-desktop"><div className="cc-row cc-row--fill">{cancel}{go}</div></div>
      {footer && createPortal(go, footer)}
    </form>
  );
}
