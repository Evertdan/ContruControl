import { expect, test } from 'vitest';
import { describeSystem } from './status';

const at = '2026-01-27T16:35:00.000Z';
test.each([
  [12, 'ok'],
  [1000, 'ok'],
  [1001, 'slow'],
  [null, 'down'],
])('a database that takes %j ms means %s', (ms, state) => expect(describeSystem(ms, at)).toEqual({ state, checked_at: at }));
