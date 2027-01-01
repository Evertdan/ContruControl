'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { StatePanel } from '@/components/ui/states';
import { useSend } from '@/components/use-send';
import { seePlan } from './hire';
import { address, hiredFor, nextOf, offerOf, type Subscription, useDay } from './subscription';

type Told = { onTold: (now: Subscription) => void };
/** Makes the server ask the provider: its notice may have been lost. */
function useAsk({ onTold }: Told) {
  const { busy, problem, send } = useSend();
  async function ask() {
    const now = await send<Subscription>('POST', `${address}/refresh`);
    if (now) onTold(now);
  }
  return { problem, ask, button: <Button variant="secondary" busy={busy} onClick={() => void ask()}>Revisar ahora</Button> };
}

/** For five minutes; then only when it is asked for. */
const mostLooks = 60;
/** The provider is asked the first time and every half a minute; the rest only look at what its notices changed. */
const asksEach = 6;
/** The provider sent the person back, but only the server says whether there is a plan. */
export function Waiting({ one, onLook, onTold }: Told & { one: Subscription; onLook: () => void }) {
  const [looks, setLooks] = useState(0);
  const { problem, ask, button } = useAsk({ onTold });
  useEffect(() => {
    if (looks >= mostLooks) return;
    const timer = setTimeout(() => {
      setLooks((count) => count + 1);
      if (looks % asksEach === 0) void ask();
      else onLook();
    }, 5_000);
    return () => clearTimeout(timer);
  }, [one, looks, onLook, ask]);
  return (
    <>
      {problem && <Alert tone="warning">{problem.message}</Alert>}
      <StatePanel icon="clock" title="Estamos esperando la confirmación" detail="Tu plan se activa cuando el procesador de pagos lo confirme. Puede tardar unos minutos. Si ya terminaste, no lo hagas otra vez.">
        {button}
        <Link className="cc-btn cc-btn--secondary" href="/ajustes/plan">Ver mi plan</Link>
      </StatePanel>
    </>
  );
}

/** They left the page of the provider, and it may have been after paying. */
export function Left({ onTold }: Told) {
  const { problem, button } = useAsk({ onTold });
  return <Alert tone="info" action={button}>Saliste de la página de pago y todavía no hay una confirmación. Si no terminaste, puedes intentarlo de nuevo. Si ya pagaste, espera unos minutos y revisa otra vez.{problem && ` ${problem.message}`}</Alert>;
}

/** What a change left. */
export const newsOf = (one: Subscription) => (one.next_plan ? `Tu plan cambiará a ${nextOf(one)?.name}` : `Ya tienes el plan ${offerOf(one)?.name ?? ''}`);
export function Ready({ one }: { one: Subscription }) {
  const dayOf = useDay();
  return (
    <StatePanel icon="check" tone="success" title={newsOf(one)} detail={one.next_charge_at ? `${nextOf(one) ? `Empieza con el siguiente cobro; hasta entonces sigues con ${offerOf(one)?.name}. ` : ''}El próximo cobro será el ${dayOf(one.next_charge_at)}${hiredFor(one)}.` : 'Ya puedes seguir trabajando.'}>
      {seePlan}
      <Link className="cc-btn cc-btn--secondary" href="/ajustes">Volver a Ajustes</Link>
    </StatePanel>
  );
}
