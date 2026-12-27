import { expect, test } from 'vitest';
import { formatFolio } from './folio';

test('each document has the format of guide 03', () => {
  expect(formatFolio('quote', 2026, 1)).toBe('COT-2026-0001');
  expect(formatFolio('transaction', 2026, 123)).toBe('TRX-2026-000123');
  expect(formatFolio('purchaseOrder', 2026, 1)).toBe('PED-2026-0001');
  expect(formatFolio('estimate', 2026, 1)).toBe('EST-2026-001');
  expect(formatFolio('dailyLog', 2026, 1)).toBe('BIT-2026-0001');
});
test('the number grows past its padding instead of being cut', () => expect(formatFolio('estimate', 2026, 1234)).toBe('EST-2026-1234'));
