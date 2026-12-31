import { globSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

test('the screens take today from the company, because the server refuses the tomorrow of a phone', () => {
  const own = globSync('{app,components}/**/*.tsx').filter((file) => /todayIn\(Intl[^;]*new Date\(\)\)/.test(readFileSync(file, 'utf8')));
  expect(own).toEqual([]);
});
