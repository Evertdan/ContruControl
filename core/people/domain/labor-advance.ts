import { dec } from '@/core/shared/money';
import { deductAdvances } from './advance';
import { minimumWage } from './labor';

/** What is still owed of one advance: for days already worked when it was handed over, and as a loan. */
export type LaborAdvance = { id: string; on_account_cents: number; loan_cents: number };

/** The debt of a worker can be at most one month of wage. */
const monthDays = 30;

/** Splits an advance when it is handed over. `on_account_cents` is what the same week already gave on account. */
export function splitAdvance(amount_cents: number, earned_cents: number, on_account_cents: number) {
  const on_account = Math.min(amount_cents, Math.max(0, earned_cents - on_account_cents));
  return { on_account_cents: on_account, loan_cents: amount_cents - on_account };
}

/** How much more can be lent to a worker who already owes `loans_cents`. */
export const loanRoom = (daily_wage_cents: number, loans_cents: number): number => Math.max(0, daily_wage_cents * monthDays - loans_cents);

/**
 * The most that a pay can take of the loans: 30 % of what it exceeds the minimum of the same days. `pay_cents` is days
 * plus rest, without extra hours. The minimum rounds up and the 30 % down, because it is a limit in favour of the worker.
 */
export function loanLimit(one: { pay_cents: number; days: string; minimum_cents: number; rest_included: boolean }): number {
  const wage = BigInt(minimumWage(one.minimum_cents, one.rest_included)) * dec(one.days);
  const [top, bottom] = one.rest_included ? [wage, dec('1')] : [wage * 7n, dec('6')];
  const minimum = (top + bottom - 1n) / bottom;
  const over = BigInt(one.pay_cents) - minimum;
  return over <= 0n ? 0 : Number((over * 3n) / 10n);
}

/**
 * What a pay takes: first all that is on account, then the loans up to `loan_limit_cents`. Each from the oldest: `advances` come
 * in that order. `asked` takes less than all, when that was agreed.
 */
export function deductLaborAdvances(advances: LaborAdvance[], gross_cents: number, loan_limit_cents: number, asked = Infinity) {
  const onAccount = deductAdvances(advances.map((one) => ({ id: one.id, pending_cents: one.on_account_cents })), gross_cents, asked);
  const loans = deductAdvances(advances.map((one) => ({ id: one.id, pending_cents: one.loan_cents })), onAccount.net_cents, Math.min(loan_limit_cents, asked - onAccount.deducted_cents));
  const taken = (from: typeof loans, id: string) => from.deductions.find((one) => one.id === id)?.amount_cents ?? 0;
  return {
    deductions: advances.map(({ id }) => ({ id, on_account_cents: taken(onAccount, id), loan_cents: taken(loans, id) })).filter((one) => one.on_account_cents + one.loan_cents > 0),
    deducted_cents: onAccount.deducted_cents + loans.deducted_cents, net_cents: loans.net_cents, pending_cents: onAccount.pending_cents + loans.pending_cents,
  };
}
