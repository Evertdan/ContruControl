import { expect, test } from 'vitest';
import { daysLeft, isOver, limitsOf } from './plans.ts';

test('each plan says how much fits, and the trial is the middle one', () => {
  expect([limitsOf('independent'), limitsOf('builder'), limitsOf('company')]).toEqual([{ users: 2, projects: 4 }, { users: 10, projects: 15 }, { users: 30, projects: null }]);
  expect(limitsOf('trial')).toEqual(limitsOf('builder'));
  expect([isOver(limitsOf('independent'), 'projects', 4), isOver(limitsOf('independent'), 'projects', 5), isOver(limitsOf('company'), 'projects', 1000)]).toEqual([false, true, false]);
});

test('the days that are left never go below zero', () => {
  const at = (time: string) => daysLeft('2026-01-31T18:00:00Z', new Date(time));
  expect([at('2026-01-01T18:00:00Z'), at('2026-01-31T17:59:00Z'), at('2026-01-31T18:00:00Z'), at('2026-03-01T00:00:00Z')]).toEqual([30, 1, 0, 0]);
});
