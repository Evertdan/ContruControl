import { expect, test } from 'vitest';
import { goalOf, levels } from '@/app/(privado)/simulador/simulation';
import { simulate } from '@/core/simulator/domain/simulate';

const judged = (cost_cents: number, price_cents: number, target_margin: string) => {
  const { margin_bp } = simulate([{ quantity: '1', unit_cost_cents: cost_cents }], price_cents, target_margin);
  return goalOf({ margin_bp, cost_cents, price_cents, target_margin }).label;
};

test('a price reaches its goal by its exact amounts, not by the rounded margin', () => {
  expect(judged(4_240_00, 5_653_00, '0.25')).toBe('Abajo de 25 %');
  expect(judged(4_240_00, 5_653_34, '0.25')).toBe('En meta');
  // 7 % is exactly the goal, although 0.07 × 10,000 is not exactly 700 for the machine.
  expect([judged(93_00, 100_00, '0.07'), judged(86_00, 100_00, '0.14'), judged(72_00, 100_00, '0.28')]).toEqual(['En meta', 'En meta', 'En meta']);
  expect(judged(100_00, 90_00, '0.25')).toBe('Pierdes');
});

test('each range of margin has the color of the guide', () => {
  expect(Object.values(levels).map(({ tone, label }) => [tone, label])).toEqual([['error', 'Margen muy bajo'], ['warning', 'Aceptable mínimo'], ['success', 'Buen margen'], ['success', 'Margen ideal']]);
});
