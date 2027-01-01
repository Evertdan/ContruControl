'use client';
import { useLoad } from '@/components/use-load';
import { address, hiredFor, isOwed, offerOf, type Subscription, useDay } from '../plan/subscription';

const DAY = 24 * 60 * 60 * 1000;
/**
 * What the closing does to the plan: before asking, while it is pending and after taking it back. In the trial everything keeps
 * working, so it only says when it ends, if that comes before the closing. If the plan is not known it does not promise either.
 */
export function usePlanInClosing() {
  const { status, data: one, reload } = useLoad<Subscription>(address);
  const dayOf = useDay();
  const say = (before?: string, after = before, kept = after) => ({ before, after, kept, isLoading: status === undefined && !one, reload });
  if (!one) return say('Si tienes un plan contratado, se cancela: ya no habrá más cobros y dura hasta el fin de lo pagado.', 'Si tenías un plan contratado, revisa cómo quedó en Plan y pago.');
  if (one.status === 'trialing' && !one.read_only_since) {
    const closes = one.closes_at ? new Date(one.closes_at) : new Date(new Date().getTime() + 30 * DAY);
    if (new Date(one.trial_ends_at) >= closes) return say();
    return { ...say(`Tu prueba termina el ${dayOf(one.trial_ends_at)}. Hasta entonces todo sigue funcionando; después puedes consultar y descargar, pero no capturar.`), kept: undefined };
  }
  const offer = offerOf(one);
  const name = `Tu plan ${offer?.name ?? ''}`.trim();
  // A date of the past is of something that is not known here yet, as a renewal whose notice did not arrive.
  const isToCome = (moment: string | null): moment is string => moment !== null && new Date(moment) > new Date();
  const untilDay = (moment: string | null) => `Puedes capturar hasta el ${isToCome(moment) ? dayOf(moment) : 'fin de lo pagado'}; después, solo consultar y descargar.`;
  const until = untilDay(one.current_period_ends_at);
  const isReadOnly = 'Tu empresa está en solo lectura: puedes consultar y descargar, pero no capturar.';
  // The closing ends it at once. Later, it is only still there if the provider did not answer.
  if (isOwed(one)) return say(`${name} tiene un cobro pendiente y termina al pedir el cierre. Desde ese momento puedes consultar y descargar, pero no capturar.`, `${name} tiene un cobro pendiente y todavía no pudimos terminarlo. Lo intentamos cada hora.`, `${name} tiene un cobro pendiente.`);
  if (one.read_only_since) return say(isReadOnly);
  // The provider ended it before the days of grace did.
  if (one.status === 'past_due') return say(`${name} terminó por falta de pago: ya no habrá más cobros. ${isToCome(one.grace_ends_at) ? untilDay(one.grace_ends_at) : 'Cuando terminen los días de gracia, solo podrás consultar y descargar.'}`);
  if (one.status === 'cancelled') return say(`${name} ya está cancelado: no habrá más cobros. ${until}`, `${name} está cancelado: ya no habrá más cobros. ${until}`, `${name} sigue cancelado. ${until} Si quieres seguir, consérvalo en Plan y pago.`);
  const charge = isToCome(one.next_charge_at) ? ` y se cobra el ${dayOf(one.next_charge_at)}${hiredFor(one)}` : '';
  return say(`${name} se cancela: ya no habrá más cobros. ${until}`, `Todavía no pudimos cancelar tu plan: sigue activo${charge}. Lo intentamos cada hora; también puedes cancelarlo en Plan y pago.`, `${name} sigue activo${charge}.`);
}
