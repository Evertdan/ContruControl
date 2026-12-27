import { expect, test } from 'vitest';
import { availability, firing, type LogRecord } from './alerts.ts';

const now = Date.parse('2026-12-27T12:00:00Z');
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
const many = (count: number, record: Partial<LogRecord>, minutes = 1): LogRecord[] =>
  Array.from({ length: count }, () => ({ time: ago(minutes), event: 'request', status: 200, duration_ms: 50, ...record }));
const names = (records: LogRecord[], backupFailed = false) => firing(records, now, backupFailed);

test('nothing fires without records or with normal traffic', () => {
  expect(names([])).toEqual([]);
  expect(names(many(500, {}))).toEqual([]);
});

test('more than 1 % of 500 errors in 5 minutes', () => {
  expect(names([...many(99, {}), ...many(1, { status: 500 })])).toEqual([]);
  expect(names([...many(98, {}), ...many(2, { status: 500 })])).toEqual(['errors_500']);
  expect(names([...many(98, {}), ...many(2, { status: 500 }, 6)])).toEqual([]);
});

test('95th percentile above 1 second in 10 minutes', () => {
  expect(names([...many(95, {}), ...many(5, { duration_ms: 1500 })])).toEqual([]);
  expect(names([...many(94, {}), ...many(6, { duration_ms: 1500 }, 9)])).toEqual(['slow_api']);
  expect(names([...many(100, { duration_ms: 1000 })])).toEqual([]);
  expect(names(many(10, { duration_ms: 1500 }, 11))).toEqual([]);
});

test('more than 5 % of sync operations rejected in an hour', () => {
  const sync = (count: number, outcome: string, minutes = 50) => many(count, { event: 'sync_operation', outcome, status: undefined, duration_ms: undefined }, minutes);
  expect(names([...sync(95, 'applied'), ...sync(5, 'rejected')])).toEqual([]);
  expect(names([...sync(94, 'applied'), ...sync(6, 'rejected')])).toEqual(['sync_rejected']);
  expect(names(sync(6, 'rejected', 61))).toEqual([]);
});

test('one background task that failed for good or waited more than 10 minutes', () => {
  const task = (fields: Partial<LogRecord>) => many(1, { event: 'task', status: undefined, duration_ms: undefined, ...fields });
  expect(names(task({ outcome: 'retry', wait_ms: 600_000 }))).toEqual([]);
  expect(names(task({ outcome: 'failed' }))).toEqual(['background_tasks']);
  expect(names(task({ outcome: 'done', wait_ms: 600_001 }))).toEqual(['background_tasks']);
});

test('the backup alert repeats what its own check says', () => {
  expect(names([], true)).toEqual(['backup']);
});

test('availability counts the minutes without a check as down', () => {
  const minute = (index: number, up: boolean) => ({ at: now + index * 60_000, up });
  expect(availability([], now)).toBeUndefined();
  expect(availability([minute(0, true), minute(1, false), minute(2, true), minute(3, true)], now + 3 * 60_000)).toBe(75);
  expect(availability([minute(0, true), minute(1, true)], now + 9 * 60_000)).toBe(20);
  // The host was off when the month started.
  expect(availability([minute(5, true)], now + 9 * 60_000, now)).toBe(10);
  // Two checks in the same minute count once.
  expect(availability([minute(0, true), { at: now + 20_000, up: true }], now + 60_000)).toBe(50);
});

test('the queue raises its own alert without any record', () => {
  expect(firing([], now, false, true)).toEqual(['background_tasks']);
});
