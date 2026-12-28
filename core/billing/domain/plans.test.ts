import { expect, test } from 'vitest';
import { daysLeft, isOver, limitsOf, readOnlySince } from './plans.ts';

test('each plan says how much fits, and the trial is the middle one', () => {
  expect([limitsOf('independent'), limitsOf('builder'), limitsOf('company')]).toEqual([{ users: 2, projects: 4 }, { users: 10, projects: 15 }, { users: 30, projects: null }]);
  expect(limitsOf('trial')).toEqual(limitsOf('builder'));
  expect([isOver(limitsOf('independent'), 'projects', 4), isOver(limitsOf('independent'), 'projects', 5), isOver(limitsOf('company'), 'projects', 1000)]).toEqual([false, true, false]);
});

test('the days that are left never go below zero', () => {
  const at = (time: string) => daysLeft('2026-01-31T18:00:00Z', new Date(time));
  expect([at('2026-01-01T18:00:00Z'), at('2026-01-31T17:59:00Z'), at('2026-01-31T18:00:00Z'), at('2026-03-01T00:00:00Z')]).toEqual([30, 1, 0, 0]);
});

test('a company can only read once its trial, its grace or its paid period ended', () => {
  const dates = { trial_ends_at: '2026-01-31T00:00:00Z', current_period_ends_at: '2026-03-01T00:00:00Z', grace_ends_at: '2026-03-08T00:00:00Z' };
  const since = (status: 'trialing' | 'active' | 'past_due' | 'read_only' | 'cancelled', now: string, more = {}) => readOnlySince({ ...dates, ...more, status }, new Date(now));
  expect([since('trialing', '2026-01-30T23:59:59Z'), since('trialing', '2026-01-31T00:00:00Z')]).toEqual([undefined, dates.trial_ends_at]);
  expect([since('past_due', '2026-03-07T00:00:00Z'), since('past_due', '2026-03-08T00:00:00Z')]).toEqual([undefined, dates.grace_ends_at]);
  expect([since('cancelled', '2026-02-20T00:00:00Z'), since('cancelled', '2026-03-01T00:00:00Z')]).toEqual([undefined, dates.current_period_ends_at]);
  expect([since('active', '2030-01-01T00:00:00Z'), since('read_only', '2026-02-01T00:00:00Z'), since('read_only', '2026-04-01T00:00:00Z')]).toEqual([undefined, '2026-02-01T00:00:00.000Z', dates.grace_ends_at]);
  // Without a date for the grace, it is seven days from what was paid.
  expect([since('past_due', '2026-03-07T00:00:00Z', { grace_ends_at: null }), since('past_due', '2026-03-08T00:00:00Z', { grace_ends_at: null })]).toEqual([undefined, '2026-03-08T00:00:00.000Z']);
});
