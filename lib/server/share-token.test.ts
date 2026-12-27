import { expect, test } from 'vitest';
import { newShareToken, readShareToken } from './share-token';

const company = '7b0c4a52-6a0e-4f0e-9a57-1f4b9d1c2e10';

test('a token tells its company and never repeats', () => {
  const [one, other] = [newShareToken(company), newShareToken(company)];
  expect(readShareToken(one.token)).toEqual({ organizationId: company, hash: one.hash });
  expect(one.token).not.toBe(other.token);
  expect(one.token).not.toContain(one.hash);
});

test.each(['', '.', 'a.b', `${newShareToken(company).token}x`, newShareToken(company).token.slice(1), newShareToken(company).token.replace('.', '/')])('refuses %j', (token) => {
  expect(readShareToken(token)).toBeUndefined();
});
