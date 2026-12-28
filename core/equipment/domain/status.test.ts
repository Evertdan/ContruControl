import { expect, test } from 'vitest';
import { canPass, statusNames, type Status } from './status';

test('only the steps of the guide are allowed', () => {
  const all = Object.keys(statusNames) as Status[];
  const steps = all.flatMap((from) => all.filter((to) => canPass(from, to)).map((to) => `${from} → ${to}`));
  expect(steps).toEqual([
    'active → failure', 'active → maintenance', 'active → inactive', 'active → in_transit', 'failure → active', 'failure → maintenance', 'maintenance → active', 'maintenance → inactive',
    'inactive → active', 'inactive → in_transit', 'in_transit → active', 'in_transit → inactive',
  ]);
});
