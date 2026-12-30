import { marginBp, maxCostForMargin, mul, priceForMargin } from '../../shared/money.ts';

export type Cost = { quantity: string; unit_cost_cents: number };
/** How good a margin is, with the ranges of docs/modulos/14-simulador-costos.md. */
export type Level = 'danger' | 'caution' | 'good' | 'excellent';
const levelOf = (margin: number): Level => (margin < 1000 ? 'danger' : margin < 1500 ? 'caution' : margin <= 2500 ? 'good' : 'excellent');

export const lineTotal = ({ quantity, unit_cost_cents }: Cost): bigint => mul(BigInt(unit_cost_cents), quantity);

export type Simulation = {
  cost_cents: number; profit_cents: number; /** Over the sale: 1520 = 15.20 %. */ margin_bp: number; level: Level; reaches_target: boolean;
  /** The lowest price that reaches the margin with these costs, and the highest cost that keeps it with this price. */
  suggested_price_cents: number; max_cost_cents: number;
};
/** Whether a price is worth it. The price has no VAT, and the margin is over the sale. */
export function simulate(costs: Cost[], price: number, target: string): Simulation {
  const cost = costs.reduce((total, one) => total + lineTotal(one), 0n);
  const suggested = priceForMargin(cost, target);
  // Without a price there is no sale to take a margin over: it is still being written.
  const margin = price === 0 ? 0 : Number(marginBp(BigInt(price), cost));
  return {
    cost_cents: Number(cost), profit_cents: price - Number(cost), margin_bp: margin, level: levelOf(margin),
    // With the exact amounts: a rounded margin could say that it is reached when it is not.
    reaches_target: BigInt(price) >= suggested, suggested_price_cents: Number(suggested), max_cost_cents: Number(maxCostForMargin(BigInt(price), target)),
  };
}
