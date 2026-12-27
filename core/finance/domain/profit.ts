/**
 * A prudent projection, always shown as "estimada": it only goes down when what was spent, plus what
 * was ordered, is over the budget. What was collected does not change it, because an advance is not profit.
 */
export const estimatedProfit = ({ contract_cents, budget_cents, spent_cents, committed_cents }: Record<'contract_cents' | 'budget_cents' | 'spent_cents' | 'committed_cents', number>) =>
  contract_cents - Math.max(budget_cents, spent_cents + committed_cents);
