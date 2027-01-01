import { dec } from '@/core/shared/money';
import { deductAdvances, type OpenAdvance } from './advance';
import { minimumWage } from './labor';

/** What is still owed of one advance: for days already worked when it was handed over and still unpaid, and as a loan. */
export type LaborAdvance = { id: string; on_account_cents: number; loan_cents: number };

/** The debt of a worker can be at most one month of wage. */
const monthDays = 30;

/** Splits an advance when it is handed over. `on_account_cents` is what the same week already gave on account. */
export function splitAdvance(amount_cents: number, earned_cents: number, on_account_cents: number) {
  const on_account = Math.min(amount_cents, Math.max(0, earned_cents - on_account_cents));
  return { on_account_cents: on_account, loan_cents: amount_cents - on_account };
}

/**
 * What some unpaid days still back of each advance; `earnedUntil` says what they are worth until a date. Each day backs one
 * advance, from the oldest: `advances` come in that order. Whatever no day backs, because it was paid or corrected, is a loan.
 * An advance from before the first rules is on account whole, and uses up what was earned.
 */
export function backedAdvances(advances: OpenAdvance[], earnedUntil: (date: string) => number): LaborAdvance[] {
  const isOld = ({ loan_cents }: OpenAdvance) => loan_cents === undefined || loan_cents === null;
  let used = advances.filter(isOld).reduce((all, one) => all + one.pending_cents, 0);
  return advances.map((one) => {
    if (isOld(one)) return { id: one.id, on_account_cents: one.pending_cents, loan_cents: 0 };
    const { on_account_cents } = splitAdvance(one.pending_cents - one.loan_cents!, earnedUntil(one.given_on!), used);
    used += on_account_cents;
    return { id: one.id, on_account_cents, loan_cents: one.pending_cents - on_account_cents };
  });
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
