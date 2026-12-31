import { expect, test } from 'vitest';
import { stepOf } from './app-code.ts';

const secret = '12345678901234567890';

test('reads the codes of the examples of RFC 6238', () => {
  for (const [seconds, code] of [[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [20000000000, '353130']] as const) expect(stepOf(code, secret, seconds * 1000)).toBe(Math.floor(seconds / 30));
});

test('accepts a clock that is half a minute away, and no more', () => {
  expect([0, 30, 89, 90].map((seconds) => stepOf('287082', secret, seconds * 1000))).toEqual([1, 1, 1, undefined]);
  expect(stepOf('287083', secret, 59_000)).toBeUndefined();
});
