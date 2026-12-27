import { expect, test } from 'vitest';
import { addressOf, createLimit } from './rate-limit';

test('each key has its own attempts and gets them back with time', () => {
  const limit = createLimit(2, 1000);
  limit('a', 0);
  limit('a', 10);
  expect(() => limit('a', 20)).toThrow('muchos intentos');
  expect(() => limit('b', 20)).not.toThrow();
  expect(() => limit('a', 1001)).not.toThrow();
});

test('many keys never fill the memory, and the last ones still count', () => {
  const limit = createLimit(1, 1000);
  limit('back', -2000);
  for (let i = 0; i < 9_999; i += 1) limit(`${i}`, 0);
  limit('back', 1); // it returns, so it is no longer the oldest
  for (let i = 9_999; i < 15_000; i += 1) limit(`${i}`, 1);
  expect(() => limit('back', 2)).toThrow();
  expect(() => limit('14999', 2)).toThrow();
  expect(() => limit('0', 2)).not.toThrow(); // the oldest was forgotten
});

test('the address is the one our proxy adds', () => {
  const from = (value?: string) => addressOf(new Request('https://app.test/', { headers: value ? { 'x-forwarded-for': value } : {} }));
  expect([from('1.1.1.1, 2.2.2.2'), from('2.2.2.2'), from()]).toEqual(['2.2.2.2', '2.2.2.2', 'unknown']);
});
