import { expect, test } from 'vitest';
import { answered } from './tax-kind.ts';

test('two «sí» propose an exempt work, and any «no» a general one', () => {
  const half = answered({ tax_kind: 'general' }, { is_housing: true });
  expect(half.tax_kind).toBe('general');
  const both = answered(half, { builds_it_all: true });
  expect(both.tax_kind).toBe('exempt');
  expect(answered(both, { builds_it_all: false }).tax_kind).toBe('general');
});

test('an answer does not change a kind that somebody chose', () => {
  const chosen = { tax_kind: 'general', is_kind_by_hand: true } as const;
  expect(answered(chosen, { is_housing: true, builds_it_all: true })).toMatchObject({ tax_kind: 'general', is_housing: true });
});
