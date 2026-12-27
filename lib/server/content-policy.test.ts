import { expect, test } from 'vitest';
import { contentPolicy } from './content-policy';

test('the browser reaches the storage only for images and uploads', () => {
  const policy = contentPolicy('n', false, 'https://files.example.test/path').split('; ');
  expect(policy.filter((rule) => rule.includes('files.example.test'))).toEqual([
    "img-src 'self' blob: data: https://files.example.test",
    "connect-src 'self' https://files.example.test",
  ]);
  expect(contentPolicy('n', false)).toContain("connect-src 'self';");
});
