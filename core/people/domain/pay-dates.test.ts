import { expect, test } from 'vitest';
import { paySpans } from './pay-dates';

const spans = (today: string) => paySpans(today).map(({ span }) => `${span.starts_on} ${span.ends_on}`);

test('the usual periods never go beyond today', () => {
  expect(spans('2026-01-28')).toEqual(['2026-01-26 2026-01-28', '2026-01-19 2026-01-25', '2026-01-16 2026-01-28', '2026-01-01 2026-01-15']);
});

test('a fortnight ends with its month, also in February and when the year changes', () => {
  expect(spans('2026-03-01')).toEqual(['2026-02-23 2026-03-01', '2026-02-16 2026-02-22', '2026-03-01 2026-03-01', '2026-02-16 2026-02-28']);
  expect(spans('2026-01-15').slice(2)).toEqual(['2026-01-01 2026-01-15', '2025-12-16 2025-12-31']);
});
