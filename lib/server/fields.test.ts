import { expect, test } from 'vitest';
import { decimal } from './fields.ts';

test.each([['12.50', '12.5'], ['100', '100'], ['0.000', '0'], ['007.1', '7.1'], ['10.0', '10'], ['.5', undefined], ['1.2345', undefined], ['-1', undefined], ['1e3', undefined], ['123456789', undefined]])('decimal %s', (text, expected) => {
  expect(decimal(3, 'x').safeParse(text).data).toBe(expected);
});
