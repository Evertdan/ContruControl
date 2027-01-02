/** Prices without VAT, per month, and how many people and active projects fit. `null` has no limit. They are provisional: issue #57. */
export const plans = {
  independent: { name: 'Independiente', about: 'Para quien empieza a ordenar su obra.', price_cents: 399_00, users: 2, projects: 4 },
  builder: { name: 'Constructora', about: 'Para varias obras y equipo en campo.', price_cents: 1_199_00, users: 10, projects: 15 },
  company: { name: 'Empresa', about: 'Para constructoras con más personal.', price_cents: 2_999_00, users: 30, projects: null },
} as const;
export type PlanId = keyof typeof plans;
const order = Object.keys(plans);
/** They go from the smallest to the biggest. */
export const isBigger = (plan: PlanId, than: string): boolean => order.indexOf(plan) > order.indexOf(than);

export type Limits = { users: number | null; projects: number | null };
/** The trial is of the middle plan, as the screen says. */
export const limitsOf = (plan: PlanId | 'trial'): Limits => {
  const { users, projects } = plans[plan === 'trial' ? 'builder' : plan];
  return { users, projects };
};

/** Whether there are more than what fits. What was already there stays: it only stops the next one. */
export const isOver = (limits: Limits, kind: keyof Limits, count: number): boolean => limits[kind] !== null && count > limits[kind];

/** What a failed payment gives before stopping. Provisional: issue #57. */
export const graceDays = 7;
const DAY = 24 * 60 * 60 * 1000;
type Terms = { status: 'trialing' | 'active' | 'past_due' | 'read_only' | 'cancelled'; trial_ends_at: string; grace_ends_at: string | null; current_period_ends_at: string | null };
/** When the company was left without a plan, or nothing if it has one. It comes from the dates, so no task can be late to apply it. */
export function readOnlySince({ status, trial_ends_at, grace_ends_at, current_period_ends_at }: Terms, now: Date): string | undefined {
  if (status === 'active') return undefined;
  const paid = current_period_ends_at ?? trial_ends_at;
  const ended = status === 'trialing' ? trial_ends_at : status === 'cancelled' ? paid : (grace_ends_at ?? new Date(Date.parse(paid) + graceDays * DAY).toISOString());
  if (Date.parse(ended) <= now.getTime()) return ended;
  return status === 'read_only' ? now.toISOString() : undefined; // never a date to come, or what is captured now would seem to be from before
}

/** The last day counts until it ends. */
export const daysLeft = (until: string, now: Date): number => Math.max(0, Math.ceil((Date.parse(until) - now.getTime()) / DAY));
