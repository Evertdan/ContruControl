import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { call, fill, isById, kindOf, label, loadRoutes, open, queries, type Company, type Route } from './every-route';
import { createCompany, signIn } from './fixtures';
import { refused } from './refused-roles';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
const db = createDatabase(process.env.INTEGRATION_DATABASE_URL!);
let routes: Route[];
let company: Company;
let records: Record<string, string>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  for (const [name, value] of Object.entries({ DATABASE_URL: process.env.INTEGRATION_DATABASE_URL!, STORAGE_ENDPOINT: 'http://127.0.0.1:9', STORAGE_BUCKET: 'files', STORAGE_ACCESS_KEY: 'x', STORAGE_SECRET_KEY: 'x' })) vi.stubEnv(name, value);
  // A phone asks for its changes as a person, not as a role: `sync-pull.test.ts` proves it.
  routes = (await loadRoutes()).filter(({ name }) => !open(name) && name !== 'sync/pull');
  company = await createCompany(db);
  records = await fill(db, company);
}, 120_000);
afterAll(() => db.$client.end());

const enter = async (role: Role) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, [company.project]));
// What changes something is asked for a record that does not exist: the role is refused before looking for it.
const ask = (route: Route) => call(route, isById(route) && route.method === 'GET' ? records[kindOf(route.name)]! : randomUUID(), `version=1&project_id=${company.project}&${queries[route.name] ?? ''}`);

test('each role is refused exactly where the matrix says', async () => {
  const seen: Record<string, string[]> = Object.fromEntries(Object.keys(refused).map((who) => [who, []]));
  const by = new Map(routes.map((route) => [label(route), [] as Role[]]));
  for (const role of ['admin', 'manager', 'resident', 'accountant'] as const) {
    await enter(role);
    for (const route of routes) if ((await ask(route)).status === 403) by.get(label(route))!.push(role);
  }
  for (const [name, roles] of by) (seen[roles.join(' ')] ??= []).push(name);
  const sorted = (table: Record<string, string[]>) => Object.fromEntries(Object.entries(table).map(([who, names]) => [who, [...names].sort()]));
  expect(sorted(seen)).toEqual(sorted(refused));
}, 300_000);

/** The names of the fields with money that arrive with a value. */
function moneyIn(text: string): string[] {
  const found = new Set<string>();
  JSON.parse(text, (key, value) => {
    if (value !== null && /_cents$|cost|margin|wage|profit|markup|tax_rate/.test(key)) found.add(key);
    return value;
  });
  return [...found].sort();
}

test('a resident receives no costs, sale prices, profit or wages', async () => {
  const readings = async (role: Role) => {
    await enter(role);
    const found: Record<string, string[]> = {};
    for (const route of routes) {
      if (route.method !== 'GET' || route.name.endsWith('/pdf') || route.name === 'files/[id]') continue;
      const { status, text } = await ask(route);
      const money = status === 200 ? moneyIn(text) : [];
      if (money.length > 0) found[label(route)] = money;
    }
    return found;
  };
  const admin = await readings('admin');
  // The same records do have money for whoever may see it.
  expect(Object.keys(admin)).toEqual(expect.arrayContaining(['GET assets/[id]', 'GET clients', 'GET concepts', 'GET dashboard', 'GET employees/[id]', 'GET equipment/[id]']));
  // What they buy with: the price of a supplier and the total of an order.
  expect(await readings('resident')).toEqual({
    'GET me': ['auto_approve_limit_cents', 'manager_approve_limit_cents'],
    'GET products/[id]': ['current_price_cents'],
    'GET purchase-orders/[id]': ['subtotal_cents', 'tax_cents', 'tax_rate', 'total_cents'],
  });
}, 300_000);
