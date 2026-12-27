import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as archive } from '@/app/api/clients/[id]/archive/route';
import { GET as getOne, PATCH } from '@/app/api/clients/[id]/route';
import { POST as unarchive } from '@/app/api/clients/[id]/unarchive/route';
import { GET, POST } from '@/app/api/clients/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
type Company = Awaited<ReturnType<typeof createCompany>>;
let company: Company;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => { company = await createCompany(db); await as('admin'); });
afterAll(() => db.$client.end());

/** From now on, the requests come from a new person with this role. */
const as = async (role: Role, where = company, projects: string[] = []) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(where, role, projects));

const request = (method: string, body?: unknown, query = '') => new Request(`https://app.test/api/clients${query}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const create = (body: object) => POST(request('POST', body));
const list = async (query = '') => (await GET(request('GET', undefined, query))).json();
const code = async (answer: Response | Promise<Response>) => (await answer).status;
const data = { name: 'Familia García', contact_name: 'Ana García', phone: '771 555 0101', email: 'Ana@Ejemplo.test', city: 'Pachuca', rfc: 'gaga800101ab1', notes: '', address: null };
const audit = () => company.run(async (tx) => (await tx.execute(sql`select summary, changes from audit_log order by created_at`)).rows);

test('a client is registered once, clean and on the record', async () => {
  const id = randomUUID();
  const first = await create({ id, ...data });
  expect(first.status).toBe(201);
  const saved = { id, name: 'Familia García', contact_name: 'Ana García', phone: '7715550101', email: 'ana@ejemplo.test', address: null, city: 'Pachuca', rfc: 'GAGA800101AB1', notes: null, version: 1, archived_at: null };
  expect(await first.json()).toEqual(saved);
  const again = await create({ id, ...data });
  expect([again.status, await again.json()]).toEqual([200, saved]);
  const other = await create({ id, ...data, name: 'Otra familia' });
  expect([other.status, (await other.json()).error.code]).toEqual([409, 'IDEMPOTENCY_CONFLICT']);
  expect(await (await getOne(request('GET'), on(id))).json()).toEqual(saved);
  expect((await audit()).map(({ summary }) => summary)).toEqual(['Registró a Familia García.']);
});

test('each wrong field says what to do', async () => {
  const answer = await create({ id: randomUUID(), name: ' A ', phone: '123', email: 'ana', rfc: 'X', notes: 'x'.repeat(501) });
  expect(answer.status).toBe(422);
  expect((await answer.json()).error.fields).toEqual({
    name: 'Escribe al menos 2 letras.', contact_name: 'Escribe este dato.', phone: 'Escribe los 10 dígitos del teléfono.',
    email: 'Revisa el correo.', rfc: 'Revisa el RFC: 12 o 13 letras y números.', notes: 'Máximo 500 caracteres.',
  });
  expect(await code(create({ id: randomUUID(), ...data, organization_id: company.id }))).toBe(422);
  expect(await code(create({ id: randomUUID(), ...data, name: 'a\0b' }))).toBe(400);
  expect(await code(create({ id: randomUUID(), ...data, name: 'a\\u0000b' }))).toBe(201); // a backslash and letters are plain text
});

test('editing needs the version that the person saw', async () => {
  const id = randomUUID();
  await create({ id, ...data });
  const edited = await PATCH(request('PATCH', { version: 1, ...data, phone: '7715550199' }), on(id));
  expect([edited.status, await edited.json()]).toMatchObject([200, { phone: '7715550199', version: 2 }]);
  const late = await PATCH(request('PATCH', { version: 1, ...data, name: 'Tarde' }), on(id));
  expect([late.status, await late.json()]).toMatchObject([409, { error: { code: 'VERSION_CONFLICT', current: { name: 'Familia García', version: 2 } } }]);
  // What is not sent is never erased.
  const partial = await PATCH(request('PATCH', { version: 2, name: data.name, contact_name: data.contact_name, phone: data.phone }), on(id));
  expect([partial.status, Object.keys((await partial.json()).error.fields)]).toEqual([422, ['email', 'address', 'city', 'rfc', 'notes']]);
  expect((await audit())[1]).toEqual({ summary: 'Editó a Familia García.', changes: { phone: { from: '7715550101', to: '7715550199' } } });
});

test('with active projects it is not archived; without them it keeps its history', async () => {
  const [client] = (await list()).data;
  const refused = await archive(request('POST'), on(client.id));
  expect([refused.status, (await refused.json()).error]).toMatchObject([409, { code: 'CLIENT_HAS_ACTIVE_PROJECTS', message: 'Cliente ficticio tiene 1 obra activa. Termínala o cancélala antes de archivarlo.' }]);
  await company.run((tx) => tx.execute(sql`update projects set status = 'completed', status_reason = 'Entregada' where id = ${company.project}`));
  expect(await (await archive(request('POST'), on(client.id))).json()).toMatchObject({ version: 2, archived_at: expect.any(String) });
  expect(await (await archive(request('POST'), on(client.id))).json()).toMatchObject({ version: 2 });
  expect((await list()).data).toEqual([]);
  expect((await list('?archived=true')).data).toMatchObject([{ name: 'Cliente ficticio' }]);
  const { rows } = await company.run((tx) => tx.execute(sql`select c.name from projects p join clients c on c.id = p.client_id`));
  expect(rows).toEqual([{ name: 'Cliente ficticio' }]);
  expect(await (await unarchive(request('POST'), on(client.id))).json()).toMatchObject({ archived_at: null, version: 3 });
  expect(await audit()).toEqual([
    { summary: 'Archivó a Cliente ficticio.', changes: { archived: { from: false, to: true } } },
    { summary: 'Restauró a Cliente ficticio.', changes: { archived: { from: true, to: false } } },
  ]);
});

test('the list goes by name in pages, with projects and balance', async () => {
  const [client] = (await list()).data;
  for (const name of ['zeta', 'Alfa', 'beta']) await create({ id: randomUUID(), ...data, name });
  await company.run((tx) => tx.execute(sql`insert into receivables (id, organization_id, created_by, client_id, debtor_name, project_id, source_type, description, due_date, subtotal_cents, total_cents, paid_cents, status) values
    (${randomUUID()}, ${company.id}, 'user', ${client.id}, 'x', ${company.project}, 'advance', 'x', '2026-02-01', 1000, 1000, 300, 'partial'),
    (${randomUUID()}, ${company.id}, 'user', ${client.id}, 'x', null, 'other', 'x', '2026-02-01', 50, 50, 0, 'open'),
    (${randomUUID()}, ${company.id}, 'user', ${client.id}, 'x', ${company.project}, 'advance', 'x', '2026-02-01', 9000, 9000, 0, 'cancelled')`));
  const seen = [];
  let cursor = '';
  do {
    const page = await list(`?limit=2${cursor}`);
    seen.push(...page.data);
    cursor = page.next_cursor && `&cursor=${page.next_cursor}`;
  } while (cursor);
  expect(seen.map(({ name }) => name)).toEqual(['Alfa', 'beta', 'Cliente ficticio', 'zeta']);
  expect(seen[2]).toMatchObject({ active_projects: 1, balance_cents: 750 });
  for (const query of ['?limit=0', '?limit=101', '?cursor=x']) expect(await code(GET(request('GET', undefined, query)))).toBe(422);
  // A manager sees every client, but only the numbers of their projects.
  await company.run((tx) => tx.execute(sql`update clients set archived_at = now() where name = 'zeta'`));
  expect([(await list()).data.length, (await list('?archived=true')).data[0].name]).toEqual([3, 'zeta']);
  await as('manager');
  expect((await list()).data[2]).toMatchObject({ active_projects: 0, balance_cents: 0 });
  await as('manager', company, [company.project]);
  expect((await list()).data[2]).toMatchObject({ active_projects: 1, balance_cents: 700 });
});

test('each role does what guide 07 says, and other companies see nothing', async () => {
  const id = randomUUID();
  await create({ id, ...data });
  await as('accountant');
  expect(await code(getOne(request('GET'), on(id)))).toBe(200);
  const writes = () => Promise.all([create({ id: randomUUID(), ...data }), PATCH(request('PATCH', { version: 1, ...data }), on(id)), archive(request('POST'), on(id)), unarchive(request('POST'), on(id))].map(code));
  expect(await writes()).toEqual([403, 403, 403, 403]);
  await as('resident');
  expect([await code(GET(request('GET'))), await code(getOne(request('GET'), on(id))), ...(await writes())]).toEqual([403, 403, 403, 403, 403, 403]);
  await as('admin', await createCompany(db));
  expect((await writes()).slice(1)).toEqual([404, 404, 404]);
  expect(await code(create({ id, ...data }))).toBe(409);
  expect(await code(getOne(request('GET'), on('x')))).toBe(404);
  vi.mocked(currentIdentity).mockResolvedValue(null);
  expect(await code(GET(request('GET')))).toBe(401);
});

test('clients are found, filtered and sorted', async () => {
  await company.run((tx) => tx.execute(sql`update clients set archived_at = now()`));
  const people = [
    { name: 'Familia García', contact_name: 'Ana Núñez', phone: '7715550101', email: 'ana@uno.test' },
    { name: 'Logística 100% del Norte', contact_name: 'Luis Ruiz', phone: '5512345678', email: 'luis_r@dos.test' },
    { name: 'Marta López', contact_name: 'Marta López', phone: '7715550103', email: null },
  ].map((person) => ({ ...data, ...person, id: randomUUID() }));
  for (const person of people) await create(person);
  const [garcia, norte, marta] = people.map(({ id }) => id);
  const project = randomUUID();
  await company.run(async (tx) => {
    await tx.execute(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days, status) values (${project}, ${company.id}, 'user', ${norte}, 'Nave', 'Pachuca', 100, 0.16, '2026-01-05', 30, 'active')`);
    for (const [client, cents, day] of [[garcia, 500, '1 day'], [norte, 900, '-2 days'], [marta, 500, '1 day'], [garcia, 100, '0 days']] as const) {
      await tx.execute(sql`insert into receivables (id, organization_id, created_by, client_id, debtor_name, source_type, description, due_date, subtotal_cents, total_cents) values (${randomUUID()}, ${company.id}, 'user', ${client}, 'x', 'other', 'x', (now() at time zone 'America/Mexico_City')::date + ${day}::interval, ${cents}, ${cents})`);
    }
    await tx.execute(sql`update receivables set paid_cents = total_cents, status = 'paid' where client_id = ${marta}`);
  });
  const names = async (query: string) => (await list(`?${new URLSearchParams(query)}`)).data.map(({ name }: { name: string }) => name.split(' ').at(-1));
  for (const [query, expected] of [
    ['q=garcia', ['García']], ['q=NUÑEZ', ['García']], ['q=dos.test', ['Norte']], ['q=%2B52 771 555', []], ['q=771 555', ['García', 'López']], ['q=%2B52 771 555 0103', ['López']],
    ['q=100%25', ['Norte']], ['q=_', ['Norte']], ['q=nadie', []],
    ['balance=owed', ['García', 'Norte']], ['balance=overdue', ['Norte']], ['projects=active', ['Norte']], ['projects=none', ['García', 'López']],
    ['order=balance', ['Norte', 'García', 'López']], ['order=recent', ['López', 'Norte', 'García']], ['balance=owed&projects=none&q=ana', ['García']],
  ] as const) expect([query, await names(query)]).toEqual([query, expected]);
  // Two clients that owe the same keep a fixed order between pages.
  await create({ ...data, id: randomUUID(), name: 'Sin deuda' });
  for (const order of ['name', 'balance', 'recent']) {
    const all = (await list(`?order=${order}`)).data;
    const paged = [];
    let cursor: string | null = '';
    while (cursor !== null) {
      const page = await list(`?order=${order}&limit=1${cursor && `&cursor=${cursor}`}`);
      paged.push(...page.data);
      cursor = page.next_cursor;
    }
    expect(paged).toEqual(all);
    expect(Object.keys(all[0])).not.toContain('place');
  }
  const { next_cursor: byName } = await list('?limit=1');
  const forged = Buffer.from(JSON.stringify(['recent:2026-99-99', garcia])).toString('base64url');
  for (const query of [`?order=balance&cursor=${byName}`, `?order=recent&cursor=${forged}`, '?order=x', '?balance=x', '?projects=x', '?archived=x']) expect(await code(GET(request('GET', undefined, query)))).toBe(422);
});
