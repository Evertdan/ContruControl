import { useMember } from '@/components/navigation/member';
import { formatDay, todayIn } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';

export type Limits = { users: number | null; projects: number | null };
export type Offer = { id: string; name: string; about: string; price_cents: number; tax_cents: number; total_cents: number; /** What is accepted, to show as it is. */ consent_text: string } & Limits;
export type Price = { subtotal_cents: number; tax_cents: number; total_cents: number };
export type Postponed = { /** In the time zone of the company. */ day: string; /** Null is not known. */ total_cents: number | null };
/** What the server says of the plan: docs/05. The tests check that it is the same type. */
export type Subscription = {
  plan: string; status: 'trialing' | 'active' | 'past_due' | 'read_only' | 'cancelled'; trial_ends_at: string; trial_days_left: number | null; read_only_since: string | null; grace_ends_at: string | null; current_period_ends_at: string | null;
  closes_at: string | null; can_pay: boolean; is_hired: boolean; /** Null is not known. */ hired_price: Price | null; /** Null is at once. */ first_charge_at: string | null; /** A smaller one, that starts with the next charge. */ next_plan: string | null; /** What the charge will be if a cancelled one goes on. */ keep: (Price & { plan: string; next_charge_at: string; consent_text: string }) | null; next_charge_at: string | null; /** It waits because the email that tells of it did not leave. */ postponed_charge: Postponed | null;
  limits: Limits; usage: { users: number; projects: number }; plans: Offer[];
};
export const address = '/api/settings/subscription';

/** In the time zone of the company, like the text that is accepted: both must say the same day. */
export function useDay() {
  const { timezone } = useMember().organization;
  return (moment: string) => formatDay(timezone ? todayIn(timezone, new Date(moment)) : new Date(moment).toLocaleDateString('en-CA'));
}
export const offerOf = ({ plan, plans }: Subscription) => plans.find(({ id }) => id === plan);
/** A plan that is going on is changed; otherwise one is hired. */
export const canSwitch = ({ is_hired, status }: Subscription) => is_hired && status === 'active';
export const nextOf = ({ next_plan, plans }: Subscription) => plans.find(({ id }) => id === next_plan);
/** What is charged each month. */
export const monthly = ({ total_cents }: Pick<Price, 'total_cents'>) => `${formatMxn(BigInt(total_cents))}, IVA incluido`;
/** What the plan that is hired charges, to end a sentence: a plan can cost something else today. */
export const hiredFor = ({ hired_price }: Subscription) => (hired_price ? `: ${monthly(hired_price)}` : '');
export const sizeOf = ({ users, projects }: Limits) => `${users === null ? 'personas sin límite' : `${users} personas`} y ${projects === null ? 'obras sin límite' : `${projects} obras activas`}`;
/** The provider still tries to charge it. */
export const isOwed = ({ is_hired, status }: Pick<Subscription, 'is_hired' | 'status'>) => is_hired && (status === 'past_due' || status === 'read_only');
