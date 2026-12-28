import { expect, test } from 'vitest';
import { lineStatus } from './budget-line';

test.each([
  [95_000_00, 98_500_00, 0, 'over'], [140_000_00, 62_000_00, 38_000_00, 'on_track'], [75_000_00, 0, 0, 'not_started'], [25_000_00, 25_000_00, 0, 'exhausted'],
  [25_000_00, 20_000_00, 5_000_00, 'exhausted'], [25_000_00, 20_000_00, 5_000_01, 'over'], [0, 0, 0, 'not_started'], [0, 1, 0, 'over'],
])('a budget of %i with %i spent and %i ordered is %s', (budget_cents, spent_cents, committed_cents, status) => {
  expect(lineStatus({ budget_cents, spent_cents, committed_cents })).toBe(status);
});
