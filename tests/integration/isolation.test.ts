import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { call, fill, isById, kindOf, label, loadRoutes, open, queries, type Company, type Route } from './every-route';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let routes: Route[];
let mine: Company;
let theirs: Company;
/** A record of `theirs` for each kind of address with an id. */
let records: Record<string, string>;

beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  // The storage has an address where nobody answers: no route may get there for a record of others.
  for (const [name, value] of Object.entries({ DATABASE_URL: url, STORAGE_ENDPOINT: 'http://127.0.0.1:9', STORAGE_BUCKET: 'files', STORAGE_ACCESS_KEY: 'x', STORAGE_SECRET_KEY: 'x' })) vi.stubEnv(name, value);
  routes = await loadRoutes();
  [mine, theirs] = [await createCompany(db), await createCompany(db)];
  records = await fill(db, theirs);
});
afterAll(() => db.$client.end());

test('every address with an id has a record here, so a new one is not forgotten', () => {
  expect([...new Set(routes.filter(isById).map(({ name }) => kindOf(name)))].sort()).toEqual(Object.keys(records).sort());
});

test('without a session nothing answers, and neither does it after the access ended', async () => {
  const closed = routes.filter(({ name }) => !open(name));
  expect(closed.length).toBeGreaterThan(150);
  // As many at once as the connections of the app: the rest would wait and answer that the service is busy.
  const answers = async () => {
    const found: [string, number][] = [];
    for (let from = 0; from < closed.length; from += 10) found.push(...(await Promise.all(closed.slice(from, from + 10).map(async (route) => [label(route), (await call(route, randomUUID())).status] as [string, number]))));
    return found;
  };
  vi.mocked(currentIdentity).mockResolvedValue(null);
  expect((await answers()).filter(([, status]) => status !== 401)).toEqual([]);
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(mine, 'admin'));
  await mine.run((tx) => tx.execute(sql`update team_members set status = 'revoked'`));
  expect((await answers()).filter(([, status]) => status !== 403)).toEqual([]);
});

test('a record of another company answers as one that does not exist, and nothing of it changes', async () => {
  const picture = async () => JSON.stringify((await theirs.run((tx) => tx.execute(sql`
    select table_name, (xpath('/row/all/text()', query_to_xml(format('select coalesce(string_agg(t::text, chr(10) order by t::text), '''') as all from %I t', table_name), false, true, '')))[1]::text as rows
    from information_schema.columns where table_schema = 'public' and column_name = 'organization_id' order by table_name`))).rows);
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(mine, 'admin'));
  const before = await picture();
  expect(before).toContain('Simulación secreta');
  for (const route of routes.filter(isById)) {
    const [theirsAnswer, nobodys] = [await call(route, records[kindOf(route.name)]!), await call(route, randomUUID())];
    const plain = ({ status, text }: typeof nobodys) => ({ status, code: text.startsWith('{') ? JSON.parse(text).error?.code : text });
    expect({ route: label(route), ...plain(theirsAnswer) }).toEqual({ route: label(route), ...plain(nobodys) });
    expect(theirsAnswer.text, label(route)).not.toMatch(/secret/);
    if (route.method === 'GET') expect(theirsAnswer.status, label(route)).toBe(404);
  }
  expect(await picture()).toBe(before);
});

test('its own company does read each of them', async () => {
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(theirs, 'admin'));
  // Files and PDFs need the storage: each one has its own test.
  const readable = routes.filter((route) => isById(route) && route.method === 'GET' && !route.name.endsWith('/pdf') && kindOf(route.name) !== 'files');
  for (const route of readable) expect((await call(route, records[kindOf(route.name)]!)).status, label(route)).toBe(200);
});

test('no list has anything of another company', async () => {
  const person = await signIn(mine, 'admin');
  vi.mocked(currentIdentity).mockResolvedValue(person);
  const ids = Object.values(records);
  for (const route of routes.filter(({ name, method }) => method === 'GET' && !name.includes('[') && !open(name))) {
    // The first asks well; the second, for the project of the other company.
    for (const project of [mine.project, theirs.project]) {
      const { status, text } = await call(route, '', `project_id=${project}&user_id=${person.userId}&organization_id=${mine.id}&${queries[route.name] ?? ''}`);
      if (project === mine.project) expect(status, `${label(route)} ${text}`).toBe(200);
      expect(text, label(route)).not.toMatch(/secret/);
      expect(ids.filter((id) => text.includes(id)), label(route)).toEqual([]);
    }
  }
});

test('a resident without projects does not reach the ones of its own company', async () => {
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(theirs, 'resident'));
  for (const kind of ['projects', 'daily-logs', 'estimates', 'transactions', 'equipment', 'clients', 'employees', 'quotes', 'simulations', 'receivables', 'payables', 'payroll-periods', 'payroll-items', 'salary-advances']) {
    for (const route of routes.filter((one) => kindOf(one.name) === kind && isById(one) && one.method === 'GET')) {
      const { status, text } = await call(route, records[kind]!);
      expect([403, 404], `${label(route)}: ${status}`).toContain(status);
      expect(text, label(route)).not.toMatch(/secret/);
    }
  }
});
