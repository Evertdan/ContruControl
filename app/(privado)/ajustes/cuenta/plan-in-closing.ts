'use client';
import { useLoad } from '@/components/use-load';
import { address, isOwed, monthly, offerOf, type Subscription, useDay } from '../plan/subscription';

/**
 * What the closing does to the plan: before asking, while it is pending and after taking it back. Nothing in the trial, where
 * everything keeps working. If the plan is not known it does not promise either.
 */
export function usePlanInClosing() {
  const { status, data: one, reload } = useLoad<Subscription>(address);
  const dayOf = useDay();
  const say = (before?: string, after = before, kept = after) => ({ before, after, kept, isLoading: status === undefined && !one, reload });
  if (!one) return say('Si tienes un plan contratado, se cancela: ya no habrá más cobros y dura hasta el fin de lo pagado.', 'Si tenías un plan contratado, revisa cómo quedó en Plan y pago.');
  if (one.status === 'trialing' && !one.read_only_since) return say();
  const offer = offerOf(one);
  const name = `Tu plan ${offer?.name ?? ''}`.trim();
  const until = one.current_period_ends_at && `Puedes capturar hasta el ${dayOf(one.current_period_ends_at)}; después, solo consultar y descargar.`;
  const isReadOnly = 'Tu empresa está en solo lectura: puedes consultar y descargar, pero no capturar.';
  // The closing ends it at once. Later, it is only still there if the provider did not answer.
  if (isOwed(one)) return say(`${name} tiene un cobro pendiente y termina al pedir el cierre. Desde ese momento puedes consultar y descargar, pero no capturar.`, `${name} tiene un cobro pendiente y todavía no pudimos terminarlo. Lo intentamos cada hora.`, `${name} tiene un cobro pendiente.`);
  if (one.read_only_since) return say(isReadOnly);
  if (one.status === 'cancelled') return say(`${name} ya está cancelado: no habrá más cobros. ${until}`, `${name} está cancelado: ya no habrá más cobros. ${until}`, `${name} sigue cancelado. ${until} Si quieres seguir, consérvalo en Plan y pago.`);
  const charge = one.next_charge_at && offer ? ` y se cobra el ${dayOf(one.next_charge_at)}: ${monthly(offer)}` : '';
  return say(`${name} se cancela: ya no habrá más cobros. ${until}`, `Todavía no pudimos cancelar tu plan: sigue activo${charge}. Lo intentamos cada hora; también puedes cancelarlo en Plan y pago.`, `${name} sigue activo${charge}.`);
}
