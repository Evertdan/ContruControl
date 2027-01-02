'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useAskedId } from '@/components/use-asked-id';
import { useLoad } from '@/components/use-load';
import { Ready } from '../back';
import { Hire, seePlan, whyNot } from '../hire';
import { address, canSwitch, type Subscription } from '../subscription';
import { Switch } from '../switch';

/** A phone hires on its own page; a desktop, over the plans. */
export function HirePage() {
  const asked = useAskedId('plan');
  const { status, data, reload } = useLoad<Subscription>(address);
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  const [done, setDone] = useState<Subscription>();
  const offer = data?.plans.find(({ id }) => id === asked);
  const why = data && (whyNot(data) ?? (offer ? undefined : 'Vuelve a tu plan para elegir uno.'));
  const isSwitch = data && canSwitch(data);
  const cancel = <Link className="cc-btn cc-btn--secondary" href="/ajustes/plan">Cancelar</Link>;
  if (done) return <Screen title="Plan y pago" back="/ajustes/plan" needs="organization.close"><Ready one={done} /></Screen>;
  return (
    <Screen title={offer ? `${isSwitch ? 'Cambiar a' : 'Contratar'} ${offer.name}` : 'Contratar plan'} back="/ajustes/plan" needs="organization.close" footer={<div className="cc-slot" ref={setFooter} />}>
      {status === undefined && !data && <LoadingList label="Cargando el plan" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar el plan" onRetry={reload} />}
      {why && <Message title="No se puede contratar este plan" detail={why} action={seePlan} />}
      {data && offer && !why && isSwitch && <Switch one={data} offer={offer} footer={footer} cancel={cancel} onDone={setDone} />}
      {data && offer && !why && !isSwitch && <Hire one={data} offer={offer} footer={footer} onReload={reload} cancel={cancel} />}
    </Screen>
  );
}
