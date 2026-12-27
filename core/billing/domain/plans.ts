/** Prices without VAT, per month, and how many people and active projects fit. `null` has no limit. They are provisional: issue #57. */
export const plans = {
  independent: { name: 'Independiente', about: 'Para quien empieza a ordenar su obra.', price_cents: 399_00, users: 2, projects: 4 },
  builder: { name: 'Constructora', about: 'Para varias obras y equipo en campo.', price_cents: 1_199_00, users: 10, projects: 15 },
  company: { name: 'Empresa', about: 'Para constructoras con más personal.', price_cents: 2_999_00, users: 30, projects: null },
} as const;
export type PlanId = keyof typeof plans;

export type Limits = { users: number | null; projects: number | null };
/** The trial is of the middle plan, as the screen says. */
export const limitsOf = (plan: PlanId | 'trial'): Limits => {
  const { users, projects } = plans[plan === 'trial' ? 'builder' : plan];
  return { users, projects };
};

/** Whether there are more than what fits. What was already there stays: it only stops the next one. */
export const isOver = (limits: Limits, kind: keyof Limits, count: number): boolean => limits[kind] !== null && count > limits[kind];

const DAY = 24 * 60 * 60 * 1000;
/** The last day counts until it ends. */
export const daysLeft = (until: string, now: Date): number => Math.max(0, Math.ceil((Date.parse(until) - now.getTime()) / DAY));
