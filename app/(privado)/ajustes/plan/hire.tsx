'use client';
import Link from 'next/link';
import { type FormEvent, type ReactNode, useState } from 'react';
import { createPortal } from 'react-dom';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useSend } from '@/components/use-send';
import { money } from '../../finanzas/movement-status';
import { useLeave } from './leave';
import { isRefused, Refused } from './refused';
import { address, isOwed, type Offer, sizeOf, type Subscription, useDay } from './subscription';

const checkout = `${address}/checkout`;
type Props = { one: Subscription; offer: Offer; /** Where the action goes on a phone. */ footer?: HTMLElement | null; cancel: ReactNode; onReload: () => void };
const isLess = (next: number | null, now: number | null) => next !== null && (now === null || next < now);
/** What the company already has and would not fit in this plan. */
export const overflowOf = ({ usage }: Subscription, { users, projects }: Offer) => [
  users !== null && usage.users > users && `${users} personas y tienes ${usage.users}`,
  projects !== null && usage.projects > projects && `${projects} obras activas y tienes ${usage.projects}`,
].filter(Boolean).join('; ');
/** The text of the server, as it will be saved. `missing` is what to say if it was not accepted. */
export function Consent({ text, isAccepted, missing, onChange }: { text: string; isAccepted: boolean; missing?: string; onChange: (accepted?: string) => void }) {
  const isMissing = Boolean(missing) && !isAccepted;
  return (
    <>
      <label className="cc-choice"><input type="checkbox" checked={isAccepted} aria-invalid={isMissing} aria-describedby={isMissing ? 'consent-missing' : undefined} onChange={({ target }) => onChange(target.checked ? text : undefined)} />{text}</label>
      {isMissing && <p id="consent-missing" className="cc-field__error" role="alert">{missing}</p>}
    </>
  );
}
/** How much, since when and what is accepted. The card is only asked for by the provider, on its own page. */
export function Hire({ one, offer, footer, cancel, onReload }: Props) {
  const { busy, problem, send, forget } = useSend();
  const { isLeaving, leave } = useLeave();
  const dayOf = useDay();
  // The same after a lost answer, so it opens the same page.
  const [id, setId] = useState(() => crypto.randomUUID());
  // If the price or the date changes, its text does too, and it has to be accepted again.
  const [accepted, setAccepted] = useState<string>();
  const [isMissing, setIsMissing] = useState(false);
  const isAccepted = accepted === offer.consent_text;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || isLeaving) return;
    setIsMissing(!isAccepted);
    if (!isAccepted) return;
    const next = isRefused(problem) ? crypto.randomUUID() : id;
    setId(next);
    const answer = await send<{ url: string }>('POST', checkout, { id: next, plan: offer.id, total_cents: offer.total_cents, first_charge_at: one.first_charge_at, accepts_charges: true });
    if (answer) leave(answer.url);
  }
  const lowers = one.status === 'trialing' && (isLess(offer.users, one.limits.users) || isLess(offer.projects, one.limits.projects));
  const over = overflowOf(one, offer);
  const go = <Button type="submit" form="hire" busy={busy || isLeaving}>Continuar al pago</Button>;
  return (
    <form id="hire" className="cc-form" onSubmit={submit} noValidate>
      {problem && <Refused problem={problem} onReload={() => { forget(); setId(crypto.randomUUID()); onReload(); }} />}
      <dl className="cc-card cc-facts">
        <div><dt>Plan {offer.name}</dt><dd>{money(offer.price_cents)}</dd></div>
        <div><dt>IVA 16%</dt><dd>{money(offer.tax_cents)}</dd></div>
        <div className="cc-facts__total"><dt>Total al mes</dt><dd>{money(offer.total_cents)}</dd></div>
      </dl>
      <p>{one.first_charge_at ? `Hoy no se cobra nada. El primer cobro se hace el ${dayOf(one.first_charge_at)}. Puedes cancelar antes.` : 'El primer cobro se hace hoy, al terminar el pago.'}</p>
      {lowers && <Alert tone="warning">Tu prueba incluye {sizeOf(one.limits)}. Al contratar este plan bajan a {sizeOf(offer)} en cuanto se confirme, aunque el primer cobro sea después.</Alert>}
      {over && <Alert tone="warning">Este plan incluye {over}. Lo que ya tienes sigue igual, pero no podrás agregar más.</Alert>}
      <Alert tone="info">Se paga con tarjeta. Sus datos los captura y guarda el procesador de pagos, no ContruControl.</Alert>
      <Consent text={offer.consent_text} isAccepted={isAccepted} missing={isMissing ? 'Para contratar, autoriza el cobro de cada mes.' : undefined} onChange={setAccepted} />
      <div className="cc-only-desktop"><div className="cc-row cc-row--fill">{cancel}{go}</div></div>
      {footer && createPortal(go, footer)}
    </form>
  );
}

/** What is owed of the plan that there is. Nothing new is accepted: with the date of that plan, the server refuses to hire another one if it ended. */
export function PayOwed({ one, onReload }: { one: Subscription; onReload: () => void }) {
  const { busy, problem, send, forget } = useSend();
  const { isLeaving, leave } = useLeave();
  async function pay() {
    const answer = await send<{ url: string }>('POST', checkout, { id: crypto.randomUUID(), plan: one.plan, total_cents: one.plans.find(({ id }) => id === one.plan)?.total_cents, first_charge_at: one.first_charge_at, accepts_charges: true });
    if (answer) leave(answer.url);
  }
  return (
    <>
      {problem && <Refused problem={problem} onReload={() => { forget(); onReload(); }} />}
      <p className="cc-note">La página del procesador de pagos muestra cuánto se debe.</p>
      <Button busy={busy || isLeaving} onClick={() => void pay()}>Pagar lo pendiente</Button>
    </>
  );
}

/** Why no plan can be hired now, nor changed, or nothing if it can. */
export function whyNot({ can_pay, closes_at, is_hired, status, read_only_since }: Subscription): string | undefined {
  if (!can_pay) return 'Todavía no se puede contratar desde la app.';
  if (closes_at) return 'Se pidió cerrar la cuenta. Para contratar un plan, primero cancela el cierre.';
  if (is_hired && status === 'cancelled' && !read_only_since) return 'Tu plan está por terminar. Para cambiarlo, primero consérvalo.';
  if (isOwed({ is_hired, status })) return 'Para cambiar de plan, primero paga lo pendiente.';
  return undefined;
}
export const seePlan = <Link className="cc-btn cc-btn--primary" href="/ajustes/plan">Ver mi plan</Link>;
