import { expect, test } from 'vitest';
import { changedBy } from './daily-log';

// 27 December, 20:00 in Mexico City; in UTC it already is the 28th.
const clock = { now: new Date('2026-12-28T02:00:00Z'), timezone: 'America/Mexico_City' };

test('a change says who made it and when, with the clock of the company', () => {
  const at = (moment: string) => changedBy({ name: 'María Ruiz', at: moment }, clock);
  expect(at('2026-12-27T19:40:00Z')).toBe('María Ruiz · hoy 13:40');
  expect(at('2026-12-27T05:59:00Z')).toBe('María Ruiz · ayer 23:59');
  expect(at('2026-12-25T06:05:00Z')).toBe('María Ruiz · 25 dic 2026 00:05');
});

test('nobody is named when the server does not know who it was', () => {
  expect(changedBy(undefined, clock)).toBe('Otra persona');
  expect(changedBy({ name: null, at: '2026-12-27T19:40:00Z' }, clock)).toBe('Otra persona · hoy 13:40');
});
