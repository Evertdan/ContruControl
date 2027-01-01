/** What a worker still owes of one advance and how much of that was saved as a loan. One registered before the first rules says no loan. */
export type OpenAdvance = { id: string; pending_cents: number; loan_cents?: number | null; given_on?: string };

/**
 * How much of each advance is taken from a pay, from the oldest: `advances` come in that order. `asked` takes less
 * than all, when that was agreed. The net is never negative: what does not fit stays for the next pay.
 */
export function deductAdvances(advances: Pick<OpenAdvance, 'id' | 'pending_cents'>[], gross_cents: number, asked = Infinity) {
  let room = Math.max(0, Math.min(gross_cents, asked));
  const deductions = [];
  for (const { id, pending_cents } of advances) {
    const amount_cents = Math.min(room, pending_cents);
    if (amount_cents > 0) deductions.push({ id, amount_cents });
    room -= amount_cents;
  }
  const deducted_cents = deductions.reduce((total, one) => total + one.amount_cents, 0);
  return { deductions, deducted_cents, net_cents: gross_cents - deducted_cents, pending_cents: advances.reduce((total, one) => total + one.pending_cents, 0) - deducted_cents };
}
