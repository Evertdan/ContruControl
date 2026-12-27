import { expect, test } from 'vitest';
import type { Role } from '@/core/shared/permissions';
import { approverOf } from './expense';

const limits = { auto_approve_limit_cents: 2_000_00, manager_approve_limit_cents: 20_000_00 };

test.each<[Role, number, number, string | null]>([
  ['resident', 2_000_00, 0, null],
  ['resident', 2_001_00, 0, 'manager'],
  ['resident', 1_000_00, 1_000_01, 'manager'],
  ['accountant', 20_000_00, 0, 'manager'],
  ['resident', 20_001_00, 0, 'admin'],
  ['manager', 2_000_00, 0, null],
  ['manager', 2_001_00, 0, 'admin'],
  ['admin', 500_000_00, 0, null],
])('%s with %i after %i needs %s', (role, total, other, expected) => {
  expect(approverOf(role, total, other, limits)).toBe(expected);
});
