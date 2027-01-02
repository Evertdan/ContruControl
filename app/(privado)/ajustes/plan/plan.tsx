'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useClosing } from '@/components/navigation/closing';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { IconName } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';
import { money } from '../../finanzas/movement-status';
import { useIsWide } from '../../inventario/place-picker';
import { SettingsTabs } from '../tabs';
import { Left, newsOf, Ready, Waiting } from './back';
import { ChangePlan } from './change-plan';
import { Hire, PayOwed, whyNot } from './hire';
import { forgetPaying, wentToPay } from './leave';
import { Payments } from './payments';
import { PostponedCharge } from './postponed-charge';
import { address, canSwitch, isOwed, monthly, nextOf, offerOf, sizeOf, type Subscription, useDay } from './subscription';
import { Switch } from './switch';

const days = (left: number) => (left === 0 ? 'Tu prueba termina hoy.' : left === 1 ? 'Te queda 1 día de prueba.' : `Te quedan ${left} días de prueba.`);

function Situation({ one }: { one: Subscription }) {
  const dayOf = useDay();
  if (one.read_only_since) return <Alert tone="warning">{one.status === 'cancelled' && 'Tu plan terminó. '}Tu empresa está en solo lectura desde el {dayOf(one.read_only_since)}. Puedes consultar y descargar todo, pero no agregar ni cambiar.{isOwed(one) && ' Hay un cobro pendiente de tu plan.'}</Alert>;
  if (one.status === 'trialing') return <Alert tone="info">{days(one.trial_days_left ?? 0)} No se cobra nada hasta que elijas un plan.</Alert>;
  if (one.status === 'past_due') return <Alert tone="warning">No pudimos cobrar tu plan.{one.grace_ends_at && ` Tienes hasta el ${dayOf(one.grace_ends_at)} para ponerte al corriente; después, tu empresa queda en solo lectura.`}</Alert>;
  if (one.status === 'cancelled' && one.current_period_ends_at) return <Alert tone="info">Tu plan está cancelado: ya no habrá más cobros. Sigue activo hasta el {dayOf(one.current_period_ends_at)}; después puedes consultar y descargar, pero no capturar.</Alert>;
  return null;
}

const states: Record<Subscription['status'], { label: string; tone: Tone; icon: IconName }> = {
  trialing: { label: 'En prueba', tone: 'info', icon: 'clock' }, active: { label: 'Activo', tone: 'success', icon: 'check' }, past_due: { label: 'Cobro pendiente', tone: 'warning', icon: 'warning' },
  read_only: { label: 'Solo lectura', tone: 'warning', icon: 'warning' }, cancelled: { label: 'Cancelado', tone: 'neutral', icon: 'close' },
};
/** The plan that is hired, and what it charges next. */
function Hired({ one }: { one: Subscription }) {
  const dayOf = useDay();
  const offer = offerOf(one);
  const { label, tone, icon } = states[one.status];
  return (
    <section className="cc-card cc-section" aria-labelledby="hired">
      <div className="cc-split"><h2 id="hired">Plan {offer?.name}</h2><Badge tone={tone} icon={icon}>{label}</Badge></div>
      {one.next_charge_at && (
        <dl className="cc-facts">
          <div><dt>Próximo cobro</dt><dd>{dayOf(one.next_charge_at)}</dd></div>
          {one.hired_price && <div><dt>Total</dt><dd>{monthly(one.hired_price)}</dd></div>}
        </dl>
      )}
      {one.next_plan && one.next_charge_at && <p className="cc-note">Ese día tu plan cambia a {nextOf(one)?.name}. Hasta entonces sigues con {offer?.name}.</p>}
    </section>
  );
}

const used = (count: number, limit: number | null) => (limit === null ? `${count}, sin límite` : `${count} de ${limit}`);
/** What the company has, how much of it is used, and the plans that there are. */
export function Plan({ isBack, hasLeft }: { isBack: boolean; hasLeft: boolean }) {
  const isAdmin = Boolean(permissions['organization.close'][useMember().organization.role]);
  const { status, data, reload } = useLoad<Subscription>(address);
  // What a change answered or the provider said, until something newer is loaded.
  const [told, setTold] = useState<{ over: Subscription; now: Subscription; /** What to say of a change. */ news?: string }>();
  const one = told && told.over === data ? told.now : data;
  const isErasing = Boolean(useClosing().closing?.has_started);
  const isWide = useIsWide();
  const [chosen, setChosen] = useState<string>();
  const [wasPaying] = useState(() => hasLeft || wentToPay());
  useEffect(() => {
    forgetPaying();
    if (hasLeft) window.history.replaceState(null, '', '/ajustes/plan'); // it is said once
  }, [hasLeft]);
  const why = one && whyNot(one);
  const canHire = isAdmin && one && !why;
  const offer = canHire ? one.plans.find(({ id }) => id === chosen) : undefined;
  const tell = (now: Subscription, news?: string) => setTold(data && { over: data, now, news });
  const change = { onDone: (now: Subscription) => tell(now, now.status === 'active' ? 'Tu plan sigue activo.' : undefined), onReload: reload };
  const isSwitch = one && canSwitch(one);
  const isNews = isBack && isAdmin && one && (one.is_hired ? one.status === 'active' : one.can_pay);
  return (
    <Screen title="Plan y pago" back="/ajustes" needs="organization.read">
      <SettingsTabs />
      {status === undefined && !one && <LoadingList label="Cargando tu plan" />}
      {status !== undefined && !one && <LoadProblem status={status} title="No pudimos cargar tu plan" onRetry={reload} />}
      {isNews && (one.is_hired ? <Ready one={one} /> : <Waiting one={one} onLook={reload} onTold={tell} />)}
      {one && !isNews && (
        <>
          {wasPaying && isAdmin && one.can_pay && (!one.is_hired || isOwed(one)) && <Left onTold={tell} />}
          {told?.now === one && told.news && <Alert tone="success">{told.news}</Alert>}
          <Situation one={one} />
          <PostponedCharge charge={one.postponed_charge} />
          {one.can_pay && isAdmin && !one.closes_at && isOwed(one) && one.first_charge_at && <PayOwed one={one} onReload={reload} />}
          {one.can_pay && isAdmin && !one.closes_at && one.keep && !one.read_only_since && <ChangePlan one={one} kind="keep" {...change} />}
          {one.is_hired && <Hired one={one} />}
          <section className="cc-card cc-section" aria-labelledby="usage">
            <h2 id="usage">Lo que usas</h2>
            <dl className="cc-facts">
              <div><dt>Personas</dt><dd>{used(one.usage.users, one.limits.users)}</dd></div>
              <div><dt>Obras activas</dt><dd>{used(one.usage.projects, one.limits.projects)}</dd></div>
            </dl>
            <p className="cc-note">Al llegar al límite no puedes agregar más, pero lo que ya tienes sigue igual.</p>
          </section>
          <h2>Planes</h2>
          <ul className="cc-grid cc-plans">
            {one.plans.map(({ id, name, about, price_cents, users, projects }) => {
              const isNext = id === one.next_plan;
              const verb = !isSwitch ? 'Elegir' : id === one.plan ? 'Seguir con' : 'Cambiar a';
              const canChoose = canHire && !isNext && (!isSwitch || id !== one.plan || one.next_plan);
              const isTrial = one.plan === 'trial' && users === one.limits.users;
              return (
                <li key={id} className="cc-card cc-section" data-current={isTrial || id === one.plan}>
                  <div className="cc-split">
                    <h3>{name}</h3>
                    {id === one.plan && <Badge tone="success" icon="check">Tu plan</Badge>}
                    {isNext && <Badge tone="info" icon="clock">Siguiente cobro</Badge>}
                    {isTrial && <Badge tone="info" icon="clock">Tu prueba</Badge>}
                  </div>
                  <p><strong>{money(price_cents).replace(/\.00$/, '')}</strong> al mes + IVA</p>
                  <p>{about}</p>
                  <p className="cc-note">Hasta {sizeOf({ users, projects })}.</p>
                  {canChoose && (isWide
                    ? <Button variant={isTrial ? 'primary' : 'secondary'} aria-haspopup="dialog" onClick={() => setChosen(id)}>{verb} {name}</Button>
                    : <Link className={`cc-btn cc-btn--${isTrial ? 'primary' : 'secondary'}`} href={`/ajustes/plan/contratar?plan=${id}`}>{verb} {name}</Link>)}
                </li>
              );
            })}
          </ul>
          {(why || !isAdmin) && <p className="cc-note">{why ?? 'Solo un Admin puede contratar un plan.'}</p>}
          {isAdmin && <Payments />}
          {one.can_pay && isAdmin && !isErasing && one.is_hired && one.status !== 'cancelled' && <div className="cc-row"><ChangePlan one={one} kind="cancel" {...change} /></div>}
          {one.is_hired && !one.can_pay && isAdmin && <p className="cc-note">Por ahora tampoco se puede pagar ni cancelar tu plan desde la app.</p>}
          {isWide && offer && isSwitch && <Sheet open title={`${offer.id === one.plan ? 'Seguir con' : 'Cambiar a'} ${offer.name}`} onClose={() => setChosen(undefined)}><Switch one={one} offer={offer} cancel={<Button variant="secondary" onClick={() => setChosen(undefined)}>Volver</Button>} onDone={(now) => { setChosen(undefined); tell(now, newsOf(now)); }} /></Sheet>}
          {isWide && offer && !isSwitch && <Sheet open title={`Contratar ${offer.name}`} onClose={() => setChosen(undefined)}><Hire one={one} offer={offer} onReload={reload} cancel={<Button variant="secondary" onClick={() => setChosen(undefined)}>Cancelar</Button>} /></Sheet>}
        </>
      )}
    </Screen>
  );
}
