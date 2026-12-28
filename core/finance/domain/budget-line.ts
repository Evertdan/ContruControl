export type LineStatus = 'not_started' | 'on_track' | 'exhausted' | 'over';

/** How a line of the budget goes. What is ordered already counts, because it will have to be paid. */
export function lineStatus({ budget_cents, spent_cents, committed_cents }: { budget_cents: number; spent_cents: number; committed_cents: number }): LineStatus {
  const used = spent_cents + committed_cents;
  if (used > budget_cents) return 'over';
  if (used === 0) return 'not_started';
  return used === budget_cents ? 'exhausted' : 'on_track';
}
