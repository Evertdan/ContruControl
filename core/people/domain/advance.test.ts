import { expect, test } from 'vitest';
import { deductAdvances } from './advance';

test('an advance larger than the pay leaves the net in zero and the rest for the next one', () => {
  // Guide 04: gross of $4,025 and an advance of $5,000.
  expect(deductAdvances([{ id: 'a', pending_cents: 500_000 }], 402_500)).toEqual({ deductions: [{ id: 'a', amount_cents: 402_500 }], deducted_cents: 402_500, net_cents: 0, pending_cents: 97_500 });
});

test('it goes from the oldest to the newest, and can take only a part', () => {
  const advances = [{ id: 'old', pending_cents: 30_000 }, { id: 'new', pending_cents: 50_000 }];
  expect(deductAdvances(advances, 100_000)).toMatchObject({ deductions: [{ id: 'old', amount_cents: 30_000 }, { id: 'new', amount_cents: 50_000 }], net_cents: 20_000, pending_cents: 0 });
  expect(deductAdvances(advances, 100_000, 40_000)).toEqual({ deductions: [{ id: 'old', amount_cents: 30_000 }, { id: 'new', amount_cents: 10_000 }], deducted_cents: 40_000, net_cents: 60_000, pending_cents: 40_000 });
  for (const [gross, asked] of [[0, undefined], [100_000, 0], [100_000, -5]] as const) expect(deductAdvances(advances, gross, asked)).toEqual({ deductions: [], deducted_cents: 0, net_cents: gross, pending_cents: 80_000 });
});
