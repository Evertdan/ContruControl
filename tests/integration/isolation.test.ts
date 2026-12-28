import { randomUUID } from 'node:crypto';
import { globSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
type Company = Awaited<ReturnType<typeof createCompany>>;
type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
type Route = { name: string; method: string; handler: Handler };
/** They have no person of a company. */
/** A person without access to this company can still create or enter another: `create-organization.test.ts` and `own-companies.test.ts` prove it. */
const open = (name: string) => name === 'health' || name.startsWith('organizations') || name === 'system/status' || name === 'auth/[action]' || name === 'invitations/[token]/accept' || name.startsWith('public/');
let routes: Route[];
let mine: Company;
let theirs: Company;
/** A record of `theirs` for each kind of address with an id. */
let records: Record<string, string>;

beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  // The storage has an address where nobody answers: no route may get there for a record of others.
  for (const [name, value] of Object.entries({ DATABASE_URL: url, STORAGE_ENDPOINT: 'http://127.0.0.1:9', STORAGE_BUCKET: 'files', STORAGE_ACCESS_KEY: 'x', STORAGE_SECRET_KEY: 'x' })) vi.stubEnv(name, value);
  routes = [];
  for (const file of globSync('app/api/**/route.ts').sort()) {
    const name = file.slice('app/api/'.length, -'/route.ts'.length);
    const handlers = (await import(/* @vite-ignore */ `../../${file}`)) as Record<string, Handler>;
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) if (handlers[method]) routes.push({ name, method, handler: handlers[method] });
  }
  [mine, theirs] = [await createCompany(db), await createCompany(db)];
  records = await fill(theirs);
});
afterAll(() => db.$client.end());

async function fill(company: Company): Promise<Record<string, string>> {
  const add = async (table: string, values: Record<string, unknown>) => {
    const row = Object.entries({ id: randomUUID(), organization_id: company.id, created_by: 'user', ...values });
    await company.run((tx) => tx.execute(sql`insert into ${sql.identifier(table)} (${sql.join(row.map(([name]) => sql.identifier(name)), sql`, `)}) values (${sql.join(row.map(([, value]) => sql`${value}`), sql`, `)})`));
    return row[0]![1] as string;
  };
  const device = async () => {
    const id = randomUUID(); // it is of a person, not of a company
    await db.execute(sql`insert into push_subscriptions (id, user_id, endpoint, p256dh, auth) values (${id}, 'user', ${`https://fcm.googleapis.com/${id}`}, 'x', 'x')`);
    return id;
  };
  const project_id = company.project;
  const { rows: [client] } = await company.run((tx) => tx.execute<{ id: string }>(sql`select id from clients`));
  const [amounts, day] = [{ subtotal_cents: 100_00, tax_cents: 16_00, total_cents: 116_00 }, '2026-01-20'];
  const supplier_id = await add('suppliers', { name: 'Materiales secretos' });
  const employee_id = await add('employees', { name: 'Persona secreta', category: 'Albañil', daily_wage_cents: 500_00 });
  const period_id = await add('payroll_periods', { starts_on: '2026-01-19', ends_on: '2026-01-25' });
  const location_id = await add('inventory_locations', { name: 'Bodega secreta', kind: 'warehouse' });
  const quote_id = await add('quotes', { project_name: 'Casa secreta', tax_rate: '0.16' });
  const expense = await add('transactions', { type: 'expense', project_id, category: 'materials', description: 'Gasto secreto', occurred_on: day, payment_method: 'cash', has_invoice: true, ...amounts });
  const file_id = await add('files', { storage_key: randomUUID(), original_name: 'secreto.jpg', mime_type: 'image/jpeg', size_bytes: 10, status: 'ready' });
  await add('file_links', { file_id, entity_type: 'transaction', entity_id: expense });
  const equipment = await add('equipment', { name: 'Máquina secreta', kind: 'machinery', ownership: 'owned', monthly_cost_cents: 1, monthly_hours: 160, meter_unit: 'hours', meter_value: 1, maintenance_interval: 250, project_id });
  const advance = await add('salary_advances', { employee_id, given_on: day, amount_cents: 100_00 });
  await add('transactions', { type: 'expense', category: 'labor', description: 'Adelanto secreto', occurred_on: day, payment_method: 'cash', source_type: 'salary_advance', source_id: advance, subtotal_cents: 100_00, total_cents: 100_00 });
  return {
    clients: client!.id, projects: project_id, suppliers: supplier_id, employees: employee_id, 'payroll-periods': period_id, 'inventory/locations': location_id, quotes: quote_id, transactions: expense, files: file_id, equipment,
    'payroll-items': await add('payroll_items', { period_id, employee_id, full_days: 1, half_days: 0, overtime_hours: 0, gross_cents: 500_00, net_cents: 500_00 }),
    'salary-advances': advance,
    assets: await add('assets', { name: 'Herramienta secreta', location_id }),
    concepts: await add('concepts', { name: 'Concepto secreto', category: 'Obra', unit: 'm²', cost_cents: 100 }),
    'daily-logs': await add('daily_logs', { project_id, log_date: day, weather: 'sunny' }),
    estimates: await add('estimates', { project_id, issue_date: day, due_date: day, tax_rate: '0.16' }),
    materials: await add('materials', { name: 'Material secreto', unit: 'pza' }),
    products: await add('products', { supplier_id, name: 'Producto secreto', unit: 'pza', current_price_cents: 100 }),
    'purchase-orders': await add('purchase_orders', { supplier_id, location_id }),
    payables: await add('payables', { supplier_id, due_date: day, ...amounts }),
    receivables: await add('receivables', { debtor_name: 'Deudor secreto', source_type: 'other', description: 'Cuenta secreta', due_date: day, ...amounts }),
    'quote-templates': await add('quote_templates', { name: 'Plantilla secreta' }),
    simulations: await add('cost_simulations', { name: 'Simulación secreta', price_cents: 100, target_margin: '0.25' }),
    notifications: await add('notifications', { user_id: 'user', type: 'projects', severity: 'info', title: 'Aviso secreto', dedupe_key: 'x' }),
    'push-subscriptions': await device(),
    'settings/team/members': await add('team_members', { email: 'miembro@secreto.test', role: 'resident', status: 'active' }),
    'settings/team/invitations': await add('team_members', { email: 'invitada@secreto.test', role: 'resident', invitation_hash: randomUUID() }),
  };
}

/** What some lists need to answer. */
const queries: Record<string, string> = { attendance: 'date=2026-01-20', search: 'q=Obra', 'reports/flow': 'period=year' };
const kindOf = (name: string) => name.split('/[')[0]!;
/** What anybody could send: enough for many routes to look for the record. */
const body = { version: 1, reason: 'Prueba de acceso', name: 'Otro nombre', description: 'Otra descripción' };
async function call({ name, method, handler }: Route, id: string, query = 'version=1') {
  const params = Object.fromEntries([...name.matchAll(/\[(\w+)\]/g)].map(([, key], index) => [key, index === 0 ? id : randomUUID()]));
  const answer = await handler(new Request(`https://app.test/?${query}`, { method, ...(method !== 'GET' && { body: JSON.stringify({ id: randomUUID(), ...body }) }) }), { params: Promise.resolve(params) });
  return { status: answer.status, text: await answer.text() };
}
const label = ({ name, method }: Route) => `${method} ${name}`;
const isById = ({ name }: Route) => name.includes('[') && !open(name);

test('every address with an id has a record here, so a new one is not forgotten', () => {
  expect([...new Set(routes.filter(isById).map(({ name }) => kindOf(name)))].sort()).toEqual(Object.keys(records).sort());
});

test('without a session nothing answers, and neither does it after the access ended', async () => {
  const closed = routes.filter(({ name }) => !open(name));
  expect(closed.length).toBeGreaterThan(150);
  const answers = async () => Object.fromEntries(await Promise.all(closed.map(async (route) => [label(route), (await call(route, randomUUID())).status] as const)));
  vi.mocked(currentIdentity).mockResolvedValue(null);
  expect(Object.entries(await answers()).filter(([, status]) => status !== 401)).toEqual([]);
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(mine, 'admin'));
  await mine.run((tx) => tx.execute(sql`update team_members set status = 'revoked'`));
  expect(Object.entries(await answers()).filter(([, status]) => status !== 403)).toEqual([]);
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
