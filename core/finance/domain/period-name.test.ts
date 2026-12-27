import { expect, test } from 'vitest';
import { periodName } from './period-name.ts';

test('a whole month or year goes by its name, and the rest by its days', () => {
  const name = (from: string, to: string) => periodName({ from, to });
  expect([name('2026-01-01', '2026-01-31'), name('2028-02-01', '2028-02-29'), name('2026-01-01', '2026-12-31')]).toEqual(['de enero 2026', 'de febrero 2028', 'de 2026']);
  expect([name('2026-01-05', '2026-02-10'), name('2026-01-05', '2026-01-05')]).toEqual(['del 5 ene 2026 al 10 feb 2026', 'del 5 ene 2026']);
});
