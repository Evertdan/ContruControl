import { expect, test } from 'vitest';
import { simulate } from './simulate';

const grill = [{ quantity: '2', unit_cost_cents: 400_00 }, { quantity: '150', unit_cost_cents: 12_00 }, { quantity: '8', unit_cost_cents: 180_00 }, { quantity: '1', unit_cost_cents: 200_00 }];

test('a cost of $4,240 and a price of $5,000 leave 15.2 %, and say how to reach 25 %', () => {
  expect(simulate(grill, 5_000_00, '0.25')).toEqual({
    cost_cents: 4_240_00, profit_cents: 760_00, margin_bp: 1520, level: 'good', reaches_target: false, suggested_price_cents: 5_653_34, max_cost_cents: 3_750_00,
  });
});

test('the suggested price reaches the margin, and one cent less does not', () => {
  expect(simulate(grill, 5_653_34, '0.25').reaches_target).toBe(true);
  expect(simulate(grill, 5_653_33, '0.25')).toMatchObject({ margin_bp: 2500, reaches_target: false });
});

test('a price below the cost can be simulated, with a negative margin', () => {
  expect(simulate([{ quantity: '1', unit_cost_cents: 5_000_00 }], 4_240_00, '0.25')).toMatchObject({ profit_cents: -760_00, margin_bp: -1792, level: 'danger' });
});

test('while the price is not written there is no margin, and nothing breaks', () => {
  expect(simulate([], 0, '0.25')).toMatchObject({ cost_cents: 0, margin_bp: 0 });
  expect(simulate(grill, 0, '0.25')).toMatchObject({ margin_bp: 0, reaches_target: false, suggested_price_cents: 5_653_34 });
});

test('each range of margin has its level', () => {
  const level = (cost: number) => simulate([{ quantity: '1', unit_cost_cents: cost }], 10_000, '0').level;
  expect([9_001, 9_000, 8_501, 8_500, 7_500, 7_499].map(level)).toEqual(['danger', 'caution', 'caution', 'good', 'good', 'excellent']);
});
