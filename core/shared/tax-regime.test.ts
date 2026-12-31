import { expect, test } from 'vitest';
import { checkRegime, regimesFor } from './tax-regime';

const keys = (rfc: string) => regimesFor(rfc).map(({ key }) => key);

test('the RFC says which tax regimes are offered: 12 letters for a company and 13 for a person', () => {
  expect(keys('COT1503157H9')).toEqual(['601', '626', '620']);
  expect(keys('gara800101ab1')).toEqual(['612', '626', '621']);
  // Without an RFC, or while it is being written, any of them may be right. 623 ends on January 1, 2027.
  for (const rfc of ['', 'COT']) expect(keys(rfc)).toEqual(['601', '612', '626', '620', '621']);
});

test('a regime that is not in the list, or is not for that RFC, says what to do', () => {
  expect(checkRegime('601', 'COT1503157H9')).toBeUndefined();
  expect(checkRegime('601', null)).toBeUndefined();
  expect(checkRegime('623', null)).toBe('Elige un régimen de la lista.');
  expect(checkRegime('612', 'COT1503157H9')).toBe('Ese régimen no es para una empresa. Revisa el RFC o elige otro.');
  expect(checkRegime('601', 'GARA800101AB1')).toBe('Ese régimen no es para una persona física. Revisa el RFC o elige otro.');
});
