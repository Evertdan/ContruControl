import { expect, test } from 'vitest';
import { parsePhone, parseRfc } from './contact.ts';

test.each([
  ['771 555 0101', '7715550101'],
  ['(55) 1234-5678', '5512345678'],
  ['+52 771 555 0101', '7715550101'],
  ['+52 1 771 555 0101', '7715550101'],
  ['5215550101', '5215550101'], // 10 digits that start with 52 are a local number
  ['771 555 010', undefined],
  ['0715550101', undefined],
  ['771 555 01012', undefined],
  ['771 555 0101 ext 2', undefined],
])('phone %s', (text, expected) => expect(parsePhone(text)).toBe(expected));

test.each([
  ['cot-150315-7h9', 'COT1503157H9'],
  ['GARC800229AB1', 'GARC800229AB1'],
  ['Ñ&A010101AAA', 'Ñ&A010101AAA'],
  ['GARC810229AB1', undefined], // 1981 had no February 29
  ['GARC801301AB1', undefined],
  ['GA800101AB1', undefined],
  ['GARC800101AB', undefined],
])('RFC %s', (text, expected) => expect(parseRfc(text)).toBe(expected));
