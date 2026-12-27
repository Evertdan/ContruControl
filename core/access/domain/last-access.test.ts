import { expect, test } from 'vitest';
import { lastAccess, sentAgo } from './last-access';

// 27 December, 20:00 in Mexico City; in UTC it already is the 28th.
const clock = { now: new Date('2026-12-28T02:00:00Z'), timezone: 'America/Mexico_City' };

test('the last access uses the day and time of the person', () => {
  expect(lastAccess('2026-12-27T19:40:00Z', clock)).toBe('Hoy 13:40');
  expect(lastAccess('2026-12-27T05:59:00Z', clock)).toBe('Ayer 23:59');
  expect(lastAccess('2026-01-05T18:00:00Z', clock)).toBe('5 ene 2026');
  expect(lastAccess(null, clock)).toBe('Todavía no entra');
});

test('says how long an invitation has been waiting', () => {
  expect([sentAgo('2026-12-28T01:00:00Z', clock), sentAgo('2026-12-27T01:00:00Z', clock), sentAgo('2026-12-25T18:00:00Z', clock)]).toEqual(['enviada hoy', 'enviada ayer', 'enviada hace 2 días']);
});
