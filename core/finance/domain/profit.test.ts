import { expect, test } from 'vitest';
import { estimatedProfit } from './profit';

test.each([
  ['within the budget', 1000, 600, 100, 50, 400],
  ['over the budget with what was ordered', 1000, 600, 500, 200, 300],
  ['a loss', 1000, 600, 1100, 0, -100],
  ['without a budget, which leaves nothing to estimate', 1000, 0, 250, 0, null],
])('the estimated profit %s', (_, contract_cents, budget_cents, spent_cents, committed_cents, expected) => {
  expect(estimatedProfit({ contract_cents, budget_cents, spent_cents, committed_cents })).toBe(expected);
});
