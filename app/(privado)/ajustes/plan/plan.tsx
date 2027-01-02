'use client';
import { useState } from 'react';
import { useClosing } from '@/components/navigation/closing';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Badge, type Tone } from '@/components/ui/badge';
import type { IconName } from '@/components/ui/icon';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';
import { money } from '../../finanzas/movement-status';
import { SettingsTabs } from '../tabs';
import { ChangePlan } from './change-plan';
import { Payments } from './payments';
import { address, isOwed, monthly, offerOf, type Subscription, useDay } from './subscription';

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
      {one.next_charge_at && offer && (
        <dl className="cc-facts">
          <div><dt>Próximo cobro</dt><dd>{dayOf(one.next_charge_at)}</dd></div>
          <div><dt>Total</dt><dd>{monthly(offer)}</dd></div>
        </dl>
      )}
    </section>
  );
}

const used = (count: number, limit: number | null) => (limit === null ? `${count}, sin límite` : `${count} de ${limit}`);
/** What the company has, how much of it is used, and the plans that there are. */
export function Plan() {
  const isAdmin = Boolean(permissions['organization.close'][useMember().organization.role]);
  const { status, data, reload } = useLoad<Subscription>(address);
  // What a change answered, until something newer is loaded.
  const [told, setTold] = useState<{ over: Subscription; now: Subscription }>();
  const one = told && told.over === data ? told.now : data;
  const isErasing = Boolean(useClosing().closing?.has_started);
  const change = { onDone: (now: Subscription) => setTold(data && { over: data, now }), onReload: reload };
  return (
    <Screen title="Plan y pago" back="/ajustes" needs="organization.read">
      <SettingsTabs />
      {status === undefined && !one && <LoadingList label="Cargando tu plan" />}
      {status !== undefined && !one && <LoadProblem status={status} title="No pudimos cargar tu plan" onRetry={reload} />}
      {one && (
        <>
          {told?.now === one && one.status === 'active' && <Alert tone="success">Tu plan sigue activo.</Alert>}
          <Situation one={one} />
          {one.can_pay && isAdmin && !one.closes_at && one.is_hired && one.status === 'cancelled' && !one.read_only_since && <ChangePlan one={one} kind="keep" {...change} />}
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
              const isTrial = one.plan === 'trial' && users === one.limits.users;
              return (
                <li key={id} className="cc-card cc-section" data-current={isTrial || id === one.plan}>
                  <div className="cc-split">
                    <h3>{name}</h3>
                    {id === one.plan && <Badge tone="success" icon="check">Tu plan</Badge>}
                    {isTrial && <Badge tone="info" icon="clock">Tu prueba</Badge>}
                  </div>
                  <p><strong>{money(price_cents).replace(/\.00$/, '')}</strong> al mes + IVA</p>
                  <p>{about}</p>
                  <p className="cc-note">Hasta {users} personas y {projects === null ? 'obras sin límite' : `${projects} obras activas`}.</p>
                </li>
              );
            })}
          </ul>
          <p className="cc-note">Todavía no se puede contratar desde la app.</p>
          {isAdmin && <Payments />}
          {one.can_pay && isAdmin && !isErasing && one.is_hired && one.status !== 'cancelled' && <div className="cc-row"><ChangePlan one={one} kind="cancel" {...change} /></div>}
          {one.is_hired && !one.can_pay && isAdmin && <p className="cc-note">Por ahora tampoco se puede pagar ni cancelar tu plan desde la app.</p>}
        </>
      )}
    </Screen>
  );
}
