import { expect, test } from 'vitest';
import { receiptLines, type ReceiptDay } from './receipt';

const day = (change: Partial<ReceiptDay> = {}): ReceiptDay => ({ date: '2026-01-13', project_name: 'Casa', day_fraction: '1', overtime_hours: '0', daily_wage_cents: 40_000, overtime_rate_cents: 5_000, ...change });

test('the receipt of José has a line for the days, the half days and the overtime', () => {
  const days = [...Array.from({ length: 9 }, () => day()), day({ overtime_hours: '2.5' }), day({ overtime_hours: '1.5' }), day({ overtime_hours: '2' }), day({ day_fraction: '0.5' }), day({ day_fraction: '0' })];
  expect(receiptLines(days)).toEqual([
    { kind: 'full', quantity: '12', rate_cents: 40_000, amount_cents: 480_000 }, { kind: 'half', quantity: '1', rate_cents: 40_000, amount_cents: 20_000 }, { kind: 'overtime', quantity: '6', rate_cents: 5_000, amount_cents: 30_000 },
  ]);
});

test('each wage has its line, and half cents are rounded by day', () => {
  expect(receiptLines([day({ day_fraction: '0.5', daily_wage_cents: 33_333 }), day({ day_fraction: '0.5', daily_wage_cents: 33_333 }), day({ daily_wage_cents: 45_000 })])).toEqual([
    { kind: 'full', quantity: '1', rate_cents: 45_000, amount_cents: 45_000 }, { kind: 'half', quantity: '2', rate_cents: 33_333, amount_cents: 33_334 },
  ]);
});
