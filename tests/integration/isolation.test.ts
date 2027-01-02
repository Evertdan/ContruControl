import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { call, fill, isById, kindOf, label, loadRoutes, open, queries, type Company, type Route } from './every-route';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
vi.mock('@/lib/server/mail', () => ({ sendMail: vi.fn(async () => {}) }));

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

/** Everything that a company has. */
const pictureOf = async (company: Company) => JSON.stringify((await company.run((tx) => tx.execute(sql`
    select table_name, (xpath('/row/all/text()', query_to_xml(format('select coalesce(string_agg(t::text, chr(10) order by t::text), '''') as all from %I t', table_name), false, true, '')))[1]::text as rows
    from information_schema.columns where table_schema = 'public' and column_name = 'organization_id' order by table_name`))).rows);

test('a record of another company answers as one that does not exist, and nothing of it changes', async () => {
  const picture = () => pictureOf(theirs);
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
      // What changing the plan would cost: this company has none.
      if (project === mine.project) expect(status, `${label(route)} ${text}`).toBe(route.name === 'settings/subscription/change' ? 409 : 200);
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

type Ids = Record<string, string>;
const newId = () => ({ id: randomUUID() });
const [day, file] = ['2026-01-20', { name: 'foto.jpg', type: 'image/jpeg', size: 10, sha256: 'a'.repeat(64) }];
const expense = { type: 'expense', total_cents: 100_00, has_invoice: false, category: 'materials', payment_method: 'cash', description: 'Gasto de prueba', occurred_on: day };
const project = { name: 'Obra de prueba', location: 'Puebla', start_date: '2026-01-05', execution_days: 30, contract_cents: 100_00 };
const contact = { name: 'Nombre de prueba', contact_name: 'Contacto', phone: '7715550100' };
/** A body that is right except for one id, which `ids` gives: of the own company, or of the other. `own` are always of the own one. */
const nested: [string, string, (ids: Ids, own: Ids) => object][] = [
  ['POST projects', 'client', (ids) => ({ ...newId(), ...project, client_id: ids.clients })],
  ['POST projects', 'member', (ids, own) => ({ ...newId(), ...project, client_id: own.clients, members: [ids['settings/team/members']] })],
  ['PUT projects/[id]/members', 'member', (ids) => ({ members: [ids['settings/team/members']] })],
  ['PATCH settings/team/members/[id]', 'project', (ids) => ({ role: 'resident', project_ids: [ids.projects] })],
  ['POST settings/team', 'project', (ids) => ({ email: `${randomUUID()}@ejemplo.test`, role: 'resident', project_ids: [ids.projects] })],
  ['POST employees', 'project', (ids) => ({ ...newId(), name: 'Trabajador', category: 'Albañil', daily_wage_cents: 500_00, project_ids: [ids.projects] })],
  ['POST materials', 'place', (ids) => ({ ...newId(), name: `Material ${randomUUID()}`, unit: 'pza', start: { location_id: ids['inventory/locations'], quantity: '1', unit_cost_cents: 100 } })],
  ['POST purchase-orders', 'supplier', (ids, own) => ({ ...newId(), supplier_id: ids.suppliers, location_id: own['inventory/locations'], items: [] })],
  ['POST purchase-orders', 'place', (ids, own) => ({ ...newId(), supplier_id: own.suppliers, location_id: ids['inventory/locations'], items: [] })],
  ['POST purchase-orders', 'product', (ids, own) => ({ ...newId(), supplier_id: own.suppliers, location_id: own['inventory/locations'], items: [{ ...newId(), product_id: ids.products, quantity: '1' }] })],
  ['POST transactions', 'project', (ids) => ({ ...newId(), ...expense, project_id: ids.projects })],
  ...([['transaction_id', 'transactions'], ['daily_log_id', 'daily-logs'], ['project_id', 'projects'], ['estimate_id', 'estimates'], ['material_id', 'materials'], ['asset_id', 'assets'], ['equipment_id', 'equipment']] as const).map(([field, kind]) => ['POST files', field, (ids: Ids) => ({ ...newId(), ...file, [field]: ids[kind] })] as [string, string, (ids: Ids) => object]),
];
/** The own id of a new record can also be one that the other company has. */
const taken: [string, string, object][] = [['POST clients', 'clients', contact], ['POST suppliers', 'suppliers', contact], ['POST materials', 'materials', { name: 'Material nuevo', unit: 'pza' }], ['POST files', 'files', file]];

test('an id of another company inside a right body is refused, and nothing is saved', async () => {
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(mine, 'admin'));
  const own = await fill(db, mine);
  const send = async (name: string, body: object) => {
    const route = routes.find((one) => label(one) === name)!;
    const id = own[kindOf(route.name)] ?? '';
    // With an old version, it would be refused for that and not for the id.
    const table = { PUT: 'projects', PATCH: 'team_members' }[route.method];
    const version = table && (await mine.run((tx) => tx.execute(sql`select version from ${sql.identifier(table)} where id = ${id}`))).rows[0];
    const answer = await route.handler(new Request('https://app.test/', { method: route.method, body: JSON.stringify({ ...version, ...body }) }), { params: Promise.resolve({ id }) });
    return { status: answer.status, text: await answer.text() };
  };
  await call(routes.find((one) => label(one) === 'GET me')!, ''); // the first request writes when this person came
  for (const [name, what, bodyOf] of nested) {
    const place = `${name}: ${what}`;
    const before = [await pictureOf(mine), await pictureOf(theirs)];
    const refused = await send(name, bodyOf(records, own));
    expect([404, 422], `${place} ${refused.status} ${refused.text}`).toContain(refused.status);
    expect(refused.text, place).not.toMatch(/secret/);
    expect([await pictureOf(mine), await pictureOf(theirs)], place).toEqual(before);
    // The same one with an id of its own company is accepted, so only that id was wrong.
    const accepted = await send(name, bodyOf(own, own));
    expect([200, 201], `${place} ${accepted.status} ${accepted.text}`).toContain(accepted.status);
  }
  for (const [name, kind, body] of taken) {
    const before = [await pictureOf(mine), await pictureOf(theirs)];
    const refused = await send(name, { id: records[kind], ...body });
    expect([404, 409], `${name} ${refused.status} ${refused.text}`).toContain(refused.status);
    expect(refused.text, name).not.toMatch(/secret/);
    expect([await pictureOf(mine), await pictureOf(theirs)], name).toEqual(before);
  }
});
