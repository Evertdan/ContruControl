import { dec, estimate, partialLine } from '../../shared/money.ts';

/** A concept of the budget with what the other estimates of the project already took from it. */
export type BudgetedItem = { id: string; name: string; unit: string; category: string; quantity: string; unit_price_cents: number; total_price_cents: number; taken: { quantity: string; total: string }[] };
export type Progress = { budget_item_id: string; quantity: string };
export type MeasuredItem = Progress & { unit_price_cents: number; total_cents: number };
export type Terms = { rounding_cents: number; amortization_rate: string; tax_rate: string; pending_advance: bigint };

const sum = (values: bigint[]) => values.reduce((total, value) => total + value, 0n);
const plain = (value: bigint) => {
  const [whole, rest] = [value / 1_000_000n, (value % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '')];
  return rest ? `${whole}.${rest}` : `${whole}`;
};
const takenOf = ({ taken }: BudgetedItem) => ({ quantity: sum(taken.map(({ quantity }) => dec(quantity))), total: sum(taken.map(({ total }) => BigInt(total))) });

/** What is still to be estimated of a concept. */
export function pendingOf(item: BudgetedItem) {
  const taken = takenOf(item);
  return { estimated_quantity: plain(taken.quantity), pending_quantity: plain(dec(item.quantity) - taken.quantity), estimated_cents: Number(taken.total), pending_cents: item.total_price_cents - Number(taken.total) };
}

/** The first line that asks for more than what is left, or that is not of this budget. */
export function problemOf(budget: BudgetedItem[], items: Progress[]): { index: number; pending?: string } | undefined {
  for (const [index, { budget_item_id, quantity }] of items.entries()) {
    const item = budget.find(({ id }) => id === budget_item_id);
    if (!item) return { index };
    const { pending_quantity: pending } = pendingOf(item);
    if (dec(quantity) > dec(pending)) return { index, pending };
  }
  return undefined;
}

/**
 * The amounts of an estimate. The one that completes a concept takes the rest of its line, and the one
 * that completes the last concept also takes the rounding of the quote: estimating all is the contract.
 */
export function measure(budget: BudgetedItem[], asked: Progress[], { rounding_cents, amortization_rate, tax_rate, pending_advance }: Terms) {
  const quantities = new Map(asked.map(({ budget_item_id, quantity }) => [budget_item_id, quantity]));
  const items: MeasuredItem[] = asked.map(({ budget_item_id, quantity }) => {
    const item = budget.find(({ id }) => id === budget_item_id)!;
    const total = partialLine(quantity, BigInt(item.unit_price_cents), { quantity: item.quantity, total: BigInt(item.total_price_cents) }, item.taken.map((one) => ({ quantity: one.quantity, total: BigInt(one.total) })));
    return { budget_item_id, quantity, unit_price_cents: item.unit_price_cents, total_cents: Number(total) };
  });
  const isLast = budget.every((item) => takenOf(item).quantity + dec(quantities.get(item.id) ?? '0') === dec(item.quantity));
  const rounding = isLast ? rounding_cents : 0;
  const subtotal = sum(items.map(({ total_cents }) => BigInt(total_cents))) + BigInt(rounding);
  if (subtotal < 0n) return undefined;
  const byRate = estimate(subtotal, amortization_rate, pending_advance, tax_rate);
  // The last one also returns the cents that rounding each estimate left of the advance.
  const left = pending_advance - byRate.amortization;
  const { amortization, tax, total } = isLast && byRate.amortization > 0n && left < 100n ? estimate(subtotal, '1', pending_advance, tax_rate) : byRate;
  return { items, amounts: { rounding_cents: rounding, subtotal_cents: Number(subtotal), amortization_cents: Number(amortization), tax_cents: Number(tax), total_cents: Number(total) } };
}
