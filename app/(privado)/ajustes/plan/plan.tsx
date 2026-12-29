'use client';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { formatDay } from '@/core/shared/dates';
import { money } from '../../finanzas/movement-status';
import { SettingsTabs } from '../tabs';

type Limits = { users: number | null; projects: number | null };
type Subscription = {
  plan: string; status: 'trialing' | 'active' | 'past_due' | 'read_only' | 'cancelled'; trial_days_left: number | null; read_only_since: string | null; grace_ends_at: string | null; current_period_ends_at: string | null;
  limits: Limits; usage: { users: number; projects: number }; plans: ({ id: string; name: string; about: string; price_cents: number } & Limits)[];
};
/** In the time zone of the person, like the rest of the dates that they read. */
const dayOf = (moment: string) => formatDay(new Date(moment).toLocaleDateString('en-CA'));
const days = (left: number) => (left === 0 ? 'Tu prueba termina hoy.' : left === 1 ? 'Te queda 1 día de prueba.' : `Te quedan ${left} días de prueba.`);

function Situation({ one }: { one: Subscription }) {
  if (one.read_only_since) return <Alert tone="warning">Tu empresa está en solo lectura desde el {dayOf(one.read_only_since)}. Puedes consultar y descargar todo, pero no agregar ni cambiar.</Alert>;
  if (one.status === 'trialing') return <Alert tone="info">{days(one.trial_days_left ?? 0)} No se cobra nada hasta que elijas un plan.</Alert>;
  if (one.status === 'past_due') return <Alert tone="warning">No pudimos cobrar tu plan.{one.grace_ends_at && ` Tienes hasta el ${dayOf(one.grace_ends_at)} para ponerte al corriente.`}</Alert>;
  if (one.status === 'cancelled' && one.current_period_ends_at) return <Alert tone="info">Cancelaste tu plan. Sigue activo hasta el {dayOf(one.current_period_ends_at)}.</Alert>;
  return null;
}

const used = (count: number, limit: number | null) => (limit === null ? `${count}, sin límite` : `${count} de ${limit}`);
/** What the company has, how much of it is used, and the plans that there are. Hiring enters with the payment provider. */
export function Plan() {
  const { status, data, reload } = useLoad<Subscription>('/api/settings/subscription');
  return (
    <Screen title="Plan y pago" back="/ajustes" needs="organization.read">
      <SettingsTabs />
      {status === undefined && !data && <LoadingList label="Cargando tu plan" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar tu plan" onRetry={reload} />}
      {data && (
        <>
          <Situation one={data} />
          <section className="cc-card cc-section" aria-labelledby="usage">
            <h2 id="usage">Lo que usas</h2>
            <dl className="cc-facts">
              <div><dt>Personas</dt><dd>{used(data.usage.users, data.limits.users)}</dd></div>
              <div><dt>Obras activas</dt><dd>{used(data.usage.projects, data.limits.projects)}</dd></div>
            </dl>
            <p className="cc-note">Al llegar al límite no puedes agregar más, pero lo que ya tienes sigue igual.</p>
          </section>
          <h2>Planes</h2>
          <ul className="cc-grid cc-plans">
            {data.plans.map(({ id, name, about, price_cents, users, projects }) => (
              <li key={id} className="cc-card cc-section">
                <div className="cc-split">
                  <h3>{name}</h3>
                  {id === data.plan && <Badge tone="success" icon="check">Tu plan</Badge>}
                  {data.plan === 'trial' && users === data.limits.users && <Badge tone="info" icon="clock">Tu prueba</Badge>}
                </div>
                <p><strong>{money(price_cents).replace(/\.00$/, '')}</strong> al mes + IVA</p>
                <p>{about}</p>
                <p className="cc-note">Hasta {users} personas y {projects === null ? 'obras sin límite' : `${projects} obras activas`}.</p>
              </li>
            ))}
          </ul>
          <p className="cc-note">Los precios son provisionales. Todavía no se puede contratar desde la app.</p>
          {/* Nothing charges yet, so no company has a payment. */}
          <div className="cc-only-desktop">
            <section className="cc-card cc-section" aria-labelledby="payments">
              <h2 id="payments">Pagos</h2>
              <p className="cc-note">Aún no hay pagos. Aquí verás tus facturas.</p>
            </section>
          </div>
        </>
      )}
    </Screen>
  );
}
