import { afterAll, beforeAll, expect, test } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { nextFolio } from '@/db/folios';
import { createCompany } from './fixtures';

const app = createDatabase(process.env.INTEGRATION_DATABASE_URL!);
beforeAll(() => applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!));
afterAll(() => app.$client.end());

const numbers = (count: number) => Array.from({ length: count }, (_, i) => `COT-2026-${String(i + 1).padStart(4, '0')}`);

test('20 simultaneous folios are different and consecutive', async () => {
  const { id, run } = await createCompany(app);
  const folios = await Promise.all(numbers(20).map(() => run((tx) => nextFolio(tx, id, 'quote', '2026-01-05'))));
  expect(folios.sort()).toEqual(numbers(20));
});
test('two companies can have the same folio, and each year and document starts over', async () => {
  const [a, b] = [await createCompany(app), await createCompany(app)];
  const first = (company: typeof a) => company.run((tx) => nextFolio(tx, company.id, 'quote', '2026-12-31'));
  expect([await first(a), await first(b)]).toEqual(['COT-2026-0001', 'COT-2026-0001']);
  expect(await a.run((tx) => nextFolio(tx, a.id, 'quote', '2027-01-01'))).toBe('COT-2027-0001');
  expect(await a.run((tx) => nextFolio(tx, a.id, 'estimate', '2026-12-31'))).toBe('EST-2026-001');
});
test('a folio is not used up when the document is not saved', async () => {
  const { id, run } = await createCompany(app);
  const failed = run(async (tx) => {
    await nextFolio(tx, id, 'quote', '2026-01-05');
    throw new Error('not saved');
  });
  await expect(failed).rejects.toThrow('not saved');
  expect(await run((tx) => nextFolio(tx, id, 'quote', '2026-01-05'))).toBe('COT-2026-0001');
});
test('a folio needs a real day of issue', async () => {
  const { id, run } = await createCompany(app);
  await expect(run((tx) => nextFolio(tx, id, 'quote', '2026-02-30'))).rejects.toThrow('INVALID_DATE');
});
test('a company cannot take a folio from another one', async () => {
  const [a, b] = [await createCompany(app), await createCompany(app)];
  await expect(a.run((tx) => nextFolio(tx, b.id, 'quote', '2026-01-05'))).rejects.toMatchObject({ cause: { code: '42501' } });
});
