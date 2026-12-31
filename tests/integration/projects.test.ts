import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET, PATCH } from '@/app/api/projects/[id]/route';
import { POST as changeStatus } from '@/app/api/projects/[id]/status/route';
import { GET as list, POST } from '@/app/api/projects/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let client: string;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  client = randomUUID();
  await run(sql`insert into clients (id, organization_id, created_by, name, contact_name, phone) values (${client}, ${company.id}, 'user', 'Familia Ortega', 'Ana', '7710000000')`);
  await as('admin');
});
afterAll(() => db.$client.end());

const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query));
async function as(role: Role, projects: string[] = [], where = company) {
  const session = await signIn(where, role, projects);
  vi.mocked(currentIdentity).mockResolvedValue(session);
  return (await where.run((tx) => tx.execute(sql`select id from team_members where user_id = ${session.userId}`))).rows[0]!.id as string;
}
const base = () => ({ id: randomUUID(), client_id: client, name: 'Casa Ortega', location: 'Pachuca, Hidalgo', start_date: '2025-02-09', execution_days: 90, contract_cents: 48_000_000 });
const read = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const create = async (body: object) => read(await POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) })));
const open = async (id: string) => read(await GET(new Request('https://app.test/'), on(id)));
const edit = async (id: string, body: object) => read(await PATCH(new Request('https://app.test/', { method: 'PATCH', body: JSON.stringify(body) }), on(id)));
const search = async (query = '') => read(await list(new Request(`https://app.test/api/projects${query}`)));
const names = async (query: string) => (await search(query)).body.data.map(({ name }: { name: string }) => name);

test('a project that already started is created once, with its people and one advance account', async () => {
  const resident = await as('resident');
  const me = await as('manager');
  await run(sql`update organizations set tax_rate = 0.08 where id = ${company.id}`);
  const sent = { ...base(), advance_rate: '0.30', description: ' Dos niveles ', members: [resident, resident] };
  const { id, members: _, ...fields } = sent;
  const record = { ...fields, id, version: 1, status: 'active', status_reason: null, status_changed_at: null, client_name: 'Familia Ortega', quote_id: null, description: 'Dos niveles', payment_terms: null, rounding_cents: 0, tax_kind: 'general', tax_rate: '0.08', advance_rate: '0.3' };
  expect(await create(sent)).toEqual({ status: 201, body: record });
  // The phone lost the answer and asks again, after the company changed its tax.
  await run(sql`update organizations set tax_rate = 0.16 where id = ${company.id}`);
  expect(await Promise.all([create(sent), create(sent)])).toEqual([{ status: 200, body: record }, { status: 200, body: record }]);
  expect(await open(id.toUpperCase())).toEqual({ status: 200, body: record });
  await as('manager'); // someone who is not in it cannot open it, nor by asking to create it again
  expect([(await open(id)).status, (await create(sent)).body.error?.code]).toEqual([404, 'IDEMPOTENCY_CONFLICT']);
  for (const other of [{ name: 'Otra' }, { members: [resident, await as('resident')] }]) {
    await as('admin');
    expect((await create({ ...sent, ...other })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  }
  const people = await run(sql`select team_member_id as id from project_members where project_id = ${id}`);
  expect(people.rows.map((row) => row.id).sort()).toEqual([me, resident].sort());
  const accounts = await run(sql`select debtor_name, source_type, description, due_date::text as due, subtotal_cents::int as subtotal, tax_cents::int as tax, total_cents::int as total from receivables where project_id = ${id}`);
  expect(accounts.rows).toEqual([{ debtor_name: 'Familia Ortega', source_type: 'advance', description: 'Anticipo de Casa Ortega', due: '2025-02-09', subtotal: 14_400_000, tax: 1_152_000, total: 15_552_000 }]);
  const activity = await run(sql`select summary from audit_log where project_id = ${id} order by summary`);
  expect(activity.rows).toEqual([{ summary: 'Creó la cuenta por cobrar del anticipo de Casa Ortega.' }, { summary: 'Creó la obra Casa Ortega.' }]);
});

test('an exempt project created by hand has an advance without VAT', async () => {
  const sent = { ...base(), tax_kind: 'exempt', advance_rate: '0.5' };
  const first = await create(sent);
  expect(first).toMatchObject({ status: 201, body: { tax_kind: 'exempt', tax_rate: '0' } });
  expect(await create(sent)).toEqual({ status: 200, body: first.body });
  expect((await create({ ...sent, tax_kind: 'general' })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect((await create({ ...base(), tax_kind: 'zero' })).body.error.fields).toEqual({ tax_kind: 'Elige el tipo de IVA.' });
  expect((await run(sql`select tax_cents::int as tax, total_cents::int as total from receivables where project_id = ${sent.id}`)).rows).toEqual([{ tax: 0, total: 24_000_000 }]);
});

test('without an advance there is no account, and each wrong field says what to do', async () => {
  const { body } = await create(base());
  expect((await run(sql`select 1 from receivables where project_id = ${body.id}`)).rows).toEqual([]);
  const wrong = await create({ ...base(), client_id: 'x', name: 'ab', location: '', start_date: '0000-01-01', execution_days: 731, contract_cents: 0, advance_rate: '1.1' });
  expect([wrong.status, Object.keys(wrong.body.error.fields).sort()]).toEqual([422, ['advance_rate', 'client_id', 'contract_cents', 'execution_days', 'location', 'name', 'start_date']]);
  expect((await create({ ...base(), client_id: randomUUID() })).body.error.fields).toEqual({ client_id: 'Elige un cliente.' });
  const stranger = await as('resident', [], await createCompany(db));
  await as('admin');
  const sent = { ...base(), members: [stranger] };
  expect((await create(sent)).body.error.fields).toEqual({ members: 'Una de las personas ya no está en tu equipo.' });
  await run(sql`update clients set archived_at = now() where id = ${client}`);
  expect((await create(base())).body.error.fields.client_id).toContain('archivado');
  expect((await open(sent.id)).status).toBe(404); // nothing was left half done
});

test('manager and resident see only their projects, and the resident sees no amounts', async () => {
  const { body } = await create({ ...base(), payment_terms: '30 % de anticipo' });
  const hidden = ['contract_cents', 'rounding_cents', 'tax_kind', 'tax_rate', 'advance_rate', 'payment_terms'];
  for (const [role, sees] of [['admin', 2], ['accountant', 2], ['manager', 0], ['resident', 0]] as const) {
    await as(role);
    const { status, body: found } = await search();
    expect([role, status, found.data.length, found.counts.active]).toEqual([role, 200, sees, sees]);
    expect([role, (await open(body.id)).status]).toEqual([role, sees ? 200 : 404]);
  }
  await as('manager', [body.id]);
  expect(await names('')).toEqual(['Casa Ortega']);
  expect((await open(body.id)).body.contract_cents).toBe(48_000_000);
  expect((await open(company.project)).status).toBe(404);
  await as('resident', [body.id]);
  const seen = [(await open(body.id)).body, (await search()).body.data[0]];
  for (const project of seen) expect(Object.keys(project).filter((name) => hidden.includes(name))).toEqual([]);
  expect(seen[0]).toMatchObject({ name: 'Casa Ortega', client_name: 'Familia Ortega', execution_days: 90 });
  for (const order of ['value', 'progress']) expect((await search(`?order=${order}`)).status).toBe(403);
  await as('admin', [], await createCompany(db));
  expect([(await open(body.id)).status, (await search()).body.data.length]).toEqual([404, 1]);
});

test('the list is searched, filtered, sorted and read page by page', async () => {
  for (const [name, contract_cents, status] of [['Bodega Núñez', 300, 'active'], ['Nave Sur', 900, 'suspended'], ['Barda', 500, 'completed']] as const) {
    const { body } = await create({ ...base(), name, contract_cents });
    await run(sql`update projects set status = ${status} where id = ${body.id}`);
  }
  expect((await search()).body.counts).toEqual({ active: 2, suspended: 1, completed: 1, cancelled: 0 });
  expect(await names('')).toEqual(['Barda', 'Nave Sur', 'Bodega Núñez', 'Casa de prueba']);
  expect(await names('?order=value')).toEqual(['Nave Sur', 'Barda', 'Bodega Núñez', 'Casa de prueba']);
  expect((await search('?q=barda')).body.data[0]).toMatchObject({ physical_progress: null, financial_progress: '0', estimated_profit_cents: null });
  expect(await names('?q=nunez')).toEqual(['Bodega Núñez']);
  expect(await names('?q=ORTEGA&status=suspended')).toEqual(['Nave Sur']);
  expect(await names(`?client_id=${client}&status=active`)).toEqual(['Bodega Núñez']);
  for (const order of ['recent', 'value', 'progress']) {
    const all = await names(`?order=${order}`);
    const pages: string[] = [];
    let cursor = '';
    do {
      const { body } = await search(`?order=${order}&limit=1${cursor && `&cursor=${cursor}`}`);
      pages.push(...body.data.map(({ name }: { name: string }) => name));
      cursor = body.next_cursor;
    } while (cursor);
    expect(pages).toEqual(all);
  }
  const { next_cursor } = (await search('?limit=1')).body;
  for (const query of [`?order=value&cursor=${next_cursor}`, '?status=x', '?client_id=x', '?limit=0']) expect([query, (await search(query)).status]).toEqual([query, 422]);
});

test('its data is edited with a record, by who is in charge, without touching what was agreed', async () => {
  const { body } = await create({ ...base(), advance_rate: '0.3' });
  const changes = { version: 1, name: 'Casa Ortega Ruiz', location: 'Tula', start_date: '2025-03-01', execution_days: 100, description: null, payment_terms: null };
  await as('manager', [body.id]);
  const edited = await edit(body.id, changes);
  expect(edited).toEqual({ status: 200, body: { ...body, ...changes, version: 2 } });
  // Asking again answers what was saved; other data with an old version is a conflict.
  expect(await edit(body.id, changes)).toEqual(edited);
  expect((await edit(body.id, { ...changes, location: 'Tepeji' })).body.error).toMatchObject({ code: 'VERSION_CONFLICT', current: { version: 2 } });
  expect((await edit(body.id, { ...changes, version: 2, contract_cents: 1 })).status).toBe(422);
  const { rows } = await run(sql`select summary, changes->'location' as location from audit_log where project_id = ${body.id} and action = 'project.update'`);
  expect(rows).toEqual([{ summary: 'Editó la obra Casa Ortega Ruiz.', location: { from: 'Pachuca, Hidalgo', to: 'Tula' } }]);
  for (const [role, projects, status] of [['manager', [], 404], ['resident', [body.id], 403], ['accountant', [], 403]] as const) {
    await as(role, [...projects]);
    expect([role, (await edit(body.id, { ...changes, version: 2 })).status]).toEqual([role, status]);
    if (role !== 'manager') expect((await create(base())).status).toBe(403);
  }
});

test('the state changes with a reason, only where guide 08 allows it', async () => {
  const { body } = await create(base());
  const move = async (status: string, reason: string | undefined = 'Pidió el cliente') => read(await changeStatus(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ status, reason }) }), on(body.id)));
  const admin = { ...(await vi.mocked(currentIdentity)())! };
  const boss = async () => void vi.mocked(currentIdentity).mockResolvedValue(admin);
  expect((await move('suspended', ' ')).body.error.fields).toEqual({ reason: 'Escribe el motivo.' });
  await as('manager', [body.id]);
  const suspended = await move('suspended', 'Falta de pago');
  expect(suspended).toMatchObject({ status: 200, body: { status: 'suspended', status_reason: 'Falta de pago', version: 2, status_changed_at: expect.any(String) } });
  expect(await move('suspended', 'Otra vez')).toEqual(suspended); // nothing to change
  expect((await move('completed')).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: 'Una obra suspendida no puede pasar a terminada.' });
  for (const status of ['active', 'completed']) expect((await move(status)).body.status).toBe(status);
  expect((await move('cancelled')).status).toBe(409);
  expect((await move('active')).body.error.message).toBe('Solo un Admin puede reabrir una obra terminada.');
  await boss();
  for (const status of ['active', 'cancelled']) expect((await move(status)).body.status).toBe(status);
  for (const status of ['active', 'suspended', 'completed']) expect([status, (await move(status)).status]).toEqual([status, 409]);
  const { rows } = await run(sql`select summary from audit_log where project_id = ${body.id} and action = 'project.update' order by created_at`);
  expect(rows.map((row) => row.summary)).toEqual(['Suspendió', 'Reactivó', 'Terminó', 'Reabrió', 'Canceló'].map((verb) => `${verb} la obra Casa Ortega.`));
  for (const [role, projects, status] of [['resident', [body.id], 403], ['accountant', [], 403], ['manager', [], 404]] as const) {
    await as(role, [...projects]);
    expect([role, (await move('active')).status]).toEqual([role, status]);
  }
});
