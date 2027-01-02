import { vi } from 'vitest';
import type { Database } from '@/db/client';
import { madeCompanies } from './made-companies';

type Find = (db: Database) => Promise<string[]>;
// The files share a database and run at once. Closing and erasing go through every company, so one file erased the companies of another.
vi.mock('@/db/account', async (original) => {
  const real = await original<Record<string, unknown>>();
  const own = (find: Find): Find => async (db) => (await find(db)).filter((id) => madeCompanies.has(id));
  const all = ['closingCompanies', 'dueToErase', 'filesToErase'].filter((name) => name in real);
  return { ...real, ...Object.fromEntries(all.map((name) => [name, own(real[name] as Find)])) };
});
