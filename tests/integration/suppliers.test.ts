import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as archive } from '@/app/api/suppliers/[id]/archive/route';
import { GET as getOne, PATCH } from '@/app/api/suppliers/[id]/route';
import { POST as unarchive } from '@/app/api/suppliers/[id]/unarchive/route';
import { GET, POST } from '@/app/api/suppliers/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => { company = await createCompany(db); await as('admin'); });
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const request = (method: string, body?: unknown, query = '') => new Request(`https://app.test/${query}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const list = async (query = '') => (await answerOf(GET(request('GET', undefined, query)))).body;
const names = async (query: string) => (await list(query)).data.map(({ name }: { name: string }) => name);
const detail = (id: string) => answerOf(getOne(request('GET'), on(id)));
const data = { name: 'Materiales del Centro', contact_name: 'Juan Martínez', phone: '771 555 0133', email: '', address: null, city: 'Pachuca', categories: ['Cemento', ' varilla ', 'cemento', ''], credit_days: 15, notes: null };
const add = async (fields = {}) => { const id = randomUUID(); const answer = await answerOf(POST(request('POST', { id, ...data, ...fields }))); expect(answer.status).toBe(201); return id; };
/** What was received from a supplier, in a project or for the warehouse. */
const received = (supplier: string, total: number, paid: number, due: string, project: string | null = company.project) => run(sql`
  insert into payables (id, organization_id, created_by, supplier_id, project_id, due_date, subtotal_cents, tax_cents, total_cents, paid_cents, status) values (${randomUUID()}, ${company.id}, 'user', ${supplier}, ${project}, ${due}, ${total}, 0, ${total}, ${paid}, ${paid === total ? 'paid' : 'open'})`);
async function order(supplier: string, folio: string, status: string, project: string | null = company.project) {
  const place = randomUUID();
  await run(sql`insert into inventory_locations (id, organization_id, created_by, name, kind) values (${place}, ${company.id}, 'user', ${`Bodega ${folio}`}, 'warehouse')`);
  await run(sql`insert into purchase_orders (id, organization_id, created_by, supplier_id, project_id, location_id, folio, status, status_reason) values (${randomUUID()}, ${company.id}, 'user', ${supplier}, ${project}, ${place}, ${folio}, ${status}, ${status === 'cancelled' ? 'Ya no' : null})`);
}

test('a supplier is registered once, and what they sell is a clean list', async () => {
  const id = randomUUID();
  const first = await answerOf(POST(request('POST', { id, ...data })));
  expect(first).toEqual({ status: 201, body: { id, ...data, phone: '7715550133', email: null, categories: ['cemento', 'varilla'], version: 1, archived_at: null } });
  expect((await answerOf(POST(request('POST', { id, ...data })))).status).toBe(200);
  expect((await answerOf(POST(request('POST', { id, ...data, categories: ['Block'] })))).status).toBe(409);
  const { body } = await answerOf(PATCH(request('PATCH', { version: 1, ...data, categories: ['Block, hueco'], credit_days: 0 }), on(id)));
  expect(body).toMatchObject({ categories: ['Block, hueco'], credit_days: 0, version: 2 });
  expect((await answerOf(PATCH(request('PATCH', { version: 1, ...data }), on(id)))).body.error.code).toBe('VERSION_CONFLICT');
  expect((await answerOf(POST(request('POST', { id: randomUUID(), ...data, phone: '1', credit_days: -1 })))).body.error.fields).toEqual({ phone: 'Escribe los 10 dígitos del teléfono.', credit_days: 'Escribe 0 o más.' });
});

test('it finds by name and by what they sell, and sorts by what is owed, in pages', async () => {
  const centro = await add();
  const lopez = await add({ name: 'Ferretería López', categories: ['Herramienta', 'Eléctrico'], phone: '7715550134' });
  await add({ name: 'Concretos Hidalgo', categories: ['Concreto premezclado'] });
  await received(centro, 100_00, 0, '2026-02-02');
  await received(lopez, 900_00, 100_00, '2026-02-08');
  expect(await names('?q=ferreteria')).toEqual(['Ferretería López']);
  expect(await names('?q=premezclado')).toEqual(['Concretos Hidalgo']);
  expect(await names('?category=electrico')).toEqual(['Ferretería López']);
  expect(await names('?balance=owed')).toEqual(['Ferretería López', 'Materiales del Centro']);
  for (const [order, expected] of [['name', ['Concretos Hidalgo', 'Ferretería López', 'Materiales del Centro']], ['balance', ['Ferretería López', 'Materiales del Centro', 'Concretos Hidalgo']]] as const) {
    const seen: string[] = [];
    for (let cursor: string | null = ''; cursor !== null;) {
      const page = await list(`?limit=1&order=${order}${cursor && `&cursor=${cursor}`}`);
      seen.push(...page.data.map(({ name }: { name: string }) => name));
      cursor = page.next_cursor;
      expect(page.totals).toEqual({ count: 3, purchases_cents: 1_000_00, owed_cents: 900_00 });
    }
    expect(seen).toEqual(expected);
  }
  expect((await list()).categories).toEqual(['cemento', 'Concreto premezclado', 'Eléctrico', 'Herramienta', 'varilla']);
  const { next_cursor: byName } = await list('?limit=1&order=name');
  for (const query of ['?order=x', `?order=balance&cursor=${byName}`]) expect((await answerOf(GET(request('GET', undefined, query)))).status).toBe(422);
});

test('the detail has purchases, orders and what is owed, and a message to ask for prices', async () => {
  const id = await add();
  await received(id, 500_00, 500_00, '2026-01-02');
  await received(id, 107_30, 0, '2026-02-02');
  for (const [folio, status] of [['PED-1', 'closed'], ['PED-2', 'approved'], ['PED-3', 'draft'], ['PED-4', 'cancelled']] as const) await order(id, folio, status);
  const { body } = await detail(id);
  expect(body.money).toEqual({ purchases_cents: 607_30, owed_cents: 107_30, next_due_date: '2026-02-02' });
  expect(body.orders).toMatchObject({ count: 2, latest: [{ folio: 'PED-2', status: 'approved' }, { folio: 'PED-1', status: 'closed' }] });
  expect(body.price_request.message).toBe('Hola, Juan. ¿Me pasas tus precios de cemento y varilla de esta semana?');
});

test('a resident registers and sees without money, but does not edit', async () => {
  await as('resident');
  const id = await add();
  await received(id, 100_00, 0, '2026-02-02');
  await order(id, 'PED-1', 'approved');
  await order(id, 'PED-2', 'approved', null);
  const { body } = await detail(id);
  expect(body).not.toHaveProperty('money');
  expect(body.orders).toMatchObject({ count: 2, latest: [{ folio: 'PED-2' }, { folio: 'PED-1' }] });
  const page = await list();
  expect([page.totals, page.data[0].owed_cents]).toEqual([{ count: 1 }, undefined]);
  for (const query of ['?balance=owed', '?order=balance']) expect((await answerOf(GET(request('GET', undefined, query)))).status).toBe(403);
  expect((await answerOf(PATCH(request('PATCH', { version: 1, ...data }), on(id)))).status).toBe(403);
  await as('accountant');
  expect((await answerOf(POST(request('POST', { id: randomUUID(), ...data })))).status).toBe(403);
  expect((await detail(id)).body.money.owed_cents).toBe(100_00);
});

test('a manager sees the money of their projects, and only an Admin archives', async () => {
  const id = await add();
  await received(id, 100_00, 0, '2026-02-02');
  await received(id, 900_00, 0, '2026-01-02', null);
  await as('manager');
  expect((await detail(id)).body.money).toEqual({ purchases_cents: 100_00, owed_cents: 100_00, next_due_date: '2026-02-02' });
  expect((await list()).data[0]).toMatchObject({ purchases_cents: 100_00, owed_cents: 100_00 });
  expect((await answerOf(archive(request('POST'), on(id)))).status).toBe(403);
  await as('admin');
  expect((await answerOf(archive(request('POST'), on(id)))).body.archived_at).not.toBeNull();
  expect([await names(''), await names('?archived=true')]).toEqual([[], ['Materiales del Centro']]);
  expect((await answerOf(unarchive(request('POST'), on(id)))).body.archived_at).toBeNull();
  expect((await run(sql`select summary from audit_log where entity_type = 'supplier' order by created_at`)).map(({ summary }) => summary)).toEqual(['Registró al proveedor Materiales del Centro.', 'Archivó al proveedor Materiales del Centro.', 'Restauró al proveedor Materiales del Centro.']);
});
