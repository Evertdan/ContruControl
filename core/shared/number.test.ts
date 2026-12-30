import { expect, test } from 'vitest';
import { numberText } from './number.ts';

test.each([
  ['1,250', '1250'], ['12,500.75', '12500.75'], ['1,250,000', '1250000'], ['999,999.5', '999999.5'], [' 1,250 ', '1250'],
  ['2,5', '2.5'], ['12,50', '12.50'], ['1250,5', '1250.5'], [' 2,5 ', '2.5'], ['0,5', '0.5'], ['0,125', '0.125'], ['0,1250', '0.1250'], ['0,000', '0.000'],
])('«%s» is read as %s', (text, number) => expect(numberText(text)).toBe(number));

test.each(['1,2,3', '12,5000', '1.250,50', ',5', '5,', ',', '1,25,000', '1250,500', '1,250,5', '0,125,000', '0,125.5', '012,500', '1,250.', '2,5.5', '-2,5', '1, 250', '$1,250', '2,5 m', '1,,250', '1,250\n,5'])(
  '«%s» is not a number, and stays as it was written', (text) => { expect(numberText(text)).toBe(text); expect(Number(numberText(text))).toBeNaN(); });

test.each(['', ' ', '2.5', ' 2.5 ', '1250', '1.250', 'dos', '1 250', '-3'])('«%s» has no commas and does not change', (text) => expect(numberText(text)).toBe(text));
