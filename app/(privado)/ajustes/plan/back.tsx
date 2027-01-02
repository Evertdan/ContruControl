'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { StatePanel } from '@/components/ui/states';
import { seePlan } from './hire';
import { monthly, offerOf, type Subscription, useDay } from './subscription';

/** For five minutes; then only when it is asked for. */
const mostLooks = 60;
/** The provider sent the person back, but only the server says whether there is a plan. */
export function Waiting({ one, onLook }: { one: Subscription; onLook: () => void }) {
  const [looks, setLooks] = useState(0);
  useEffect(() => {
    if (looks >= mostLooks) return;
    const timer = setTimeout(() => { setLooks((count) => count + 1); onLook(); }, 5_000);
    return () => clearTimeout(timer);
  }, [one, looks, onLook]);
  return (
    <StatePanel icon="clock" title="Estamos esperando la confirmación" detail="Tu plan se activa cuando el procesador de pagos lo confirme. Puede tardar unos minutos. Si ya terminaste, no lo hagas otra vez.">
      <Button onClick={onLook}>Revisar ahora</Button>
      <Link className="cc-btn cc-btn--secondary" href="/ajustes/plan">Ver mi plan</Link>
    </StatePanel>
  );
}

export function Ready({ one }: { one: Subscription }) {
  const dayOf = useDay();
  const offer = offerOf(one);
  return (
    <StatePanel icon="check" tone="success" title={`Ya tienes el plan ${offer?.name ?? ''}`} detail={one.next_charge_at && offer ? `El próximo cobro será el ${dayOf(one.next_charge_at)}: ${monthly(offer)}.` : 'Ya puedes seguir trabajando.'}>
      {seePlan}
      <Link className="cc-btn cc-btn--secondary" href="/ajustes">Volver a Ajustes</Link>
    </StatePanel>
  );
}
