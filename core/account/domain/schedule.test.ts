import { expect, test } from 'vitest';
import { scheduleOf } from './schedule';

const day = 86_400_000;
const closesAt = 100 * day;
const at = (now: number, { week = null as number | null, last = null as number | null } = {}) => {
  const { step, erasesAt, isDue } = scheduleOf({ closesAt, weekAt: week && week * day, lastAt: last && last * day, now: now * day });
  return [step, erasesAt / day, isDue];
};

test('on time, each notice goes out with its full lead and the date does not move', () => {
  expect(at(71)).toEqual(['asked', 100, false]);
  expect(at(93)).toEqual(['week', 100, false]);
  expect(at(98.9, { week: 93 })).toEqual(['week', 100, false]);
  expect(at(99, { week: 93 })).toEqual(['last', 100, false]);
  expect(at(99.9, { week: 93, last: 99 })).toEqual(['last', 100, false]);
  expect(at(100, { week: 93, last: 99 })).toEqual(['last', 100, true]);
});

test('a notice that goes out late moves the erasing, and an old closing starts with the one of a week', () => {
  expect(at(96)).toEqual(['week', 103, false]);
  expect(at(100, { week: 96 })).toEqual(['week', 103, false]);
  expect(at(150)).toEqual(['week', 157, false]);
  expect(at(200, { week: 150 })).toEqual(['last', 201, false]); // the last one could not go out for days
  expect(at(200.5, { last: 200 })).toEqual(['last', 201, false]);
  expect(at(201, { last: 200 })).toEqual(['last', 201, true]);
});
