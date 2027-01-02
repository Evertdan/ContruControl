import { daysBetween, formatDay, todayIn } from '../../shared/dates.ts';
import { formatMxn, mul, splitTaxIncluded } from '../../shared/money.ts';
import { daysLeft, graceDays, plans, type PlanId } from './plans.ts';

const HOUR = 60 * 60 * 1000;
export const taxRate = '0.16';
/** What is charged each month, from the price without VAT. */
export function withTax(price_cents: number) {
  const tax_cents = Number(mul(BigInt(price_cents), taxRate));
  return { tax_cents, total_cents: price_cents + tax_cents };
}
/** The parts of what the provider charges. */
export function partsOf(total_cents: number) {
  const { subtotal, tax } = splitTaxIncluded(BigInt(total_cents), taxRate);
  return { subtotal_cents: Number(subtotal), tax_cents: Number(tax), total_cents };
}

/** Whoever hires during the trial pays when it ends. Null is at once. The provider does not take a trial of less than two days, so the last ones last a little more. */
export function firstChargeAt(trialEndsAt: string | null, now: Date): string | null {
  if (!trialEndsAt || Date.parse(trialEndsAt) <= now.getTime()) return null;
  const soonest = now.getTime() + 49 * HOUR;
  return Date.parse(trialEndsAt) >= soonest ? trialEndsAt : `${new Date(soonest).toISOString().slice(0, 19)}Z`;
}

/** What the person accepts, as they read it: how much, how often, since when and how to cancel. It is saved with the consent. */
export const consentText = (plan: { name: string; total_cents: number }, day: string): string =>
  `Autorizo que se cobren cada mes a mi tarjeta ${formatMxn(BigInt(plan.total_cents))}, IVA incluido, por el plan ${plan.name}, desde el ${formatDay(day)}. Puedo cancelar en la app en cualquier momento y sin penalización: ya no habrá más cobros y el servicio sigue hasta el final del mes pagado.`;

type Period = { startsAt: string; endsAt: string };
type Running = Period & { isTrial?: boolean };
/**
 * What a bigger plan costs today: the difference between both prices for the days that are left until the next charge. A day that started
 * counts. `paid` is the last month that was paid: a charge that was postponed does not make that month longer. In the trial nothing was paid yet.
 */
export function differenceOf(from_total: number, to_price: number, running: Running, paid: Period | undefined, now: Date) {
  const days = daysLeft(running.endsAt, now);
  if (running.isTrial && !paid) return { days, ...withTax(0), subtotal_cents: 0 };
  const { startsAt, endsAt } = paid && Date.parse(running.startsAt) < Date.parse(paid.endsAt) ? paid : running;
  const month = Math.max(1, Math.round((Date.parse(endsAt) - Date.parse(startsAt)) / (24 * HOUR)));
  const subtotal_cents = Math.max(0, Math.round(((to_price - partsOf(from_total).subtotal_cents) * Math.min(days, month)) / month));
  return { days, subtotal_cents, ...withTax(subtotal_cents) };
}
/** What the person accepts to change to a bigger plan: what is charged today, and then each month. */
export const upgradeText = (plan: { name: string; total_cents: number }, today: { total_cents: number; days: number }, day: string): string =>
  `${today.total_cents > 0 ? `Autorizo que hoy se cobren a mi tarjeta ${formatMxn(BigInt(today.total_cents))}, IVA incluido, por la diferencia con el plan ${plan.name} durante los ${today.days} días que faltan para el siguiente cobro. El plan cambia cuando se confirma ese pago` : `Hoy no se cobra nada por cambiar al plan ${plan.name}`}. ${consentText(plan, day)}`;

/** What the person accepts to change to a smaller plan or, without `from`, to keep the one that they have. */
export const lowerText = (plan: { name: string; total_cents: number }, from: string | undefined, day: string): string =>
  `${from ? `Mi plan ${from} sigue hasta el ${formatDay(day)} y ese día cambia al plan ${plan.name}, sin devolución` : `Mi plan sigue siendo ${plan.name}`}. ${consentText(plan, day)}`;

/** What the charge of a cancelled plan would be if it is kept, and what is accepted to keep it: the smaller one that was waiting, if there was. */
export function keepingOf(account: Account & { hired_total_cents: number | null }, accepted: Accepted | undefined, timezone: string, now: Date) {
  const { plan, status, subscription_id, hired_total_cents, current_period_ends_at: next_charge_at } = account;
  if (!subscription_id || status !== 'cancelled' || !hired_total_cents || !next_charge_at || Date.parse(next_charge_at) <= now.getTime()) return null;
  const from = plan as PlanId;
  const to = nextPlanOf({ ...account, status: 'active' }, accepted) ?? from;
  const text = lowerText({ name: plans[to].name, total_cents: hired_total_cents }, to === from ? undefined : plans[from].name, consentDay(next_charge_at, timezone, now));
  return { plan: to, ...partsOf(hired_total_cents), next_charge_at, consent_text: text };
}

type Remote = { state: 'paid' | 'unpaid' | 'over'; startsAt: string; endsAt: string; cancelsAt: string | null; failedAt: string | null; endedAt: string | null };
type Dates = { current_period_ends_at: string | null; grace_ends_at: string | null };
/** The state of the company with this subscription. `saved` are the dates it already had: another failure does not give more days. */
export function standingOf(remote: Remote, saved: Dates | null, now: Date): Dates & { status: 'active' | 'past_due' | 'read_only' | 'cancelled' } {
  if (remote.state === 'over') {
    // Whoever was already without a plan because of a debt stays so since that day.
    const [ended, stopped] = [remote.endedAt ?? remote.endsAt, saved?.grace_ends_at];
    return { status: 'cancelled', current_period_ends_at: stopped && Date.parse(stopped) < Date.parse(ended) ? stopped : ended, grace_ends_at: null };
  }
  if (remote.state === 'paid') return { status: remote.cancelsAt ? 'cancelled' : 'active', current_period_ends_at: remote.cancelsAt ?? remote.endsAt, grace_ends_at: null };
  // The provider already opened the period that nobody paid: what was paid ended when it started.
  const dates = saved?.grace_ends_at ? saved : { current_period_ends_at: remote.startsAt, grace_ends_at: new Date(Date.parse(remote.failedAt ?? remote.startsAt) + graceDays * 24 * HOUR).toISOString() };
  return { ...dates, status: Date.parse(dates.grace_ends_at!) <= now.getTime() ? 'read_only' : 'past_due' };
}

type Account = Dates & { plan: string; status: string; trial_ends_at: string | null; subscription_id: string | null };
/** When the next charge would be: with a plan, its renewal; without one, the end of the trial or, as null, at once. */
export const nextChargeAt = (account: Account, now: Date): string | null =>
  account.subscription_id ? account.current_period_ends_at : account.plan === 'trial' && account.status === 'trialing' ? firstChargeAt(account.trial_ends_at, now) : null;

/** The terms promise an email at least five calendar days before each charge. It is asked for two days earlier, so a day without tasks or mail is not late. */
const [promisedDays, askedDays] = [5, 7];
/** Calendar days that a charge waits at most, in all, for an email that leaves. */
const waitingDays = 15;
type Accepted = { user_id: string; plan: string; at: string; total_cents: number; first_charge_at: string | null };
export type Renewal = { plan: PlanId; /** The one that it replaces. */ from?: PlanId; total_cents: number | null; /** In the time zone of the company, as `isLate`. */ day: string; isLate: boolean; /** Who hired so close to this charge that they just read it. */ acceptedBy?: string };
/** The smaller plan that starts with the next charge. Only who accepted that total says of which plan it is. */
export const nextPlanOf = ({ plan, status, hired_total_cents }: { plan: string; status: string; hired_total_cents: number | null }, accepted: { plan: string; total_cents: number } | undefined): PlanId | null =>
  status === 'active' && accepted && accepted.total_cents === hired_total_cents && accepted.plan !== plan ? (accepted.plan as PlanId) : null;
/** The charge to announce now. If it was hired with less than those days, it is not late while it is the one that was accepted. */
export function renewalOf(account: Account & { hired_total_cents: number | null }, { timezone, accepted, now }: { timezone: string; accepted?: Accepted; now: Date }): Renewal | undefined {
  const { plan, status, subscription_id, current_period_ends_at: charge, hired_total_cents: total_cents } = account;
  if (!subscription_id || status !== 'active' || plan === 'trial' || !charge || Date.parse(charge) <= now.getTime()) return undefined;
  const day = todayIn(timezone, new Date(charge));
  const daysFrom = (moment: Date) => daysBetween(todayIn(timezone, moment), day);
  if (daysFrom(now) > askedDays) return undefined;
  const isAccepted = accepted?.first_charge_at && todayIn(timezone, new Date(accepted.first_charge_at)) === day && (total_cents ?? accepted.total_cents) === accepted.total_cents && daysFrom(new Date(accepted.at)) < promisedDays;
  const next = nextPlanOf(account, accepted);
  return { plan: next ?? (plan as PlanId), ...(next && { from: plan as PlanId }), total_cents, day, isLate: !isAccepted && daysFrom(now) < promisedDays, ...(isAccepted && { acceptedBy: accepted.user_id }) };
}
/**
 * When the charge must come so that an email sent now gives the promised days: at the same hour, later. Nothing if it is about to come,
 * because the provider could charge it while it is being moved, and would charge again at `to`; nor if the plan was resumed with less days.
 * Nor after the last day that it can wait, counted from `firstAt`, when it was going to be charged before it was ever moved.
 */
export function postponedTo(charge: string, { timezone, resumedAt, firstAt = charge, now }: { timezone: string; resumedAt?: string; firstAt?: string; now: Date }): string | undefined {
  const daysTo = (from: Date, to: number) => daysBetween(todayIn(timezone, from), todayIn(timezone, new Date(to)));
  let to = Date.parse(charge);
  if (to - now.getTime() < HOUR / 30 || (resumedAt && daysTo(new Date(resumedAt), to) < promisedDays)) return undefined;
  while (daysTo(now, to) < promisedDays && canWait(new Date(to).toISOString(), { timezone, firstAt })) to += 24 * HOUR; // a day can have 25 hours
  return to === Date.parse(charge) ? undefined : new Date(to).toISOString();
}
/** Whether one day more is still within the days that a charge can wait. */
export const canWait = (charge: string, { timezone, firstAt }: { timezone: string; firstAt: string }): boolean =>
  daysBetween(todayIn(timezone, new Date(firstAt)), todayIn(timezone, new Date(Date.parse(charge) + 24 * HOUR))) <= waitingDays;
/** Whether the charge would come before the one that the person read. Later is not a problem. */
export const isSooner = (charge: string | null, read: string | null): boolean => read !== null && (charge === null || Date.parse(charge) < Date.parse(read));
export const consentDay = (charge: string | null, timezone: string, now: Date): string => todayIn(timezone, charge ? new Date(charge) : now);
