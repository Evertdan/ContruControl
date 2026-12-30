/**
 * A prudent projection, always shown as "estimada": it only goes down when what was spent, plus what
 * was ordered, is over the budget. What was collected does not change it, because an advance is not profit.
 * Without a budget there is no cost to compare with, so there is nothing to estimate: null.
 */
export const estimatedProfit = ({ contract_cents, budget_cents, spent_cents, committed_cents }: Record<'contract_cents' | 'budget_cents' | 'spent_cents' | 'committed_cents', number>) =>
  (budget_cents === 0 ? null : contract_cents - Math.max(budget_cents, spent_cents + committed_cents));
