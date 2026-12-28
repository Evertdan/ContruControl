import { expect, test } from 'vitest';
import { toPercent, toRate } from './percent.ts';

test('a rate is shown as a percentage and comes back the same', () => {
  for (const [rate, percent] of [['0.16', '16'], ['0', '0'], ['1', '100'], ['0.08', '8'], ['0.125', '12.5'], ['0.0001', '0.01'], ['0.1', '10']] as const) {
    expect([rate, toPercent(rate), toRate(percent)]).toEqual([rate, percent, rate]);
  }
});

test('what is not a percentage reaches the server as it was written', () => {
  expect(['', 'x', '-1', '16,5', '1500', ' 16 ', '16.'].map(toRate)).toEqual(['', 'x', '-1', '16,5', '15', '0.16', '0.16']);
});
