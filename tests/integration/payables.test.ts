import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as EXPORT } from '@/app/api/exports/route';
import { GET as READ } from '@/app/api/payables/[id]/route';
import { GET as LIST } from '@/app/api/payables/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let [company, supplier, site] = [] as unknown as [Awaited<ReturnType<typeof createCompany>>, string, string];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
  // A CSV does not use it, but the exports need to know where the files go.
  for (const [name, value] of Object.entries({ ENDPOINT: 'https://storage.test', BUCKET: 'files', ACCESS_KEY: 'key', SECRET_KEY: 'secret' })) vi.stubEnv(`STORAGE_${name}`, value);
});
beforeEach(async () => {
  company = await createCompany(db);
  supplier = await add('suppliers', { name: 'Concretos Hidalgo' });
  site = (await run(sql`select id from inventory_locations where project_id = ${company.project}`))[0]!.id as string;
  await as('accountant');
});
afterAll(() => db.$client.end());

const as = async (role: Role) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, [company.project]));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function add(table: string, fields: Record<string, unknown>): Promise<string> {
  const id = randomUUID();
  const all = { id, organization_id: company.id, created_by: 'user', ...fields };
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(Object.keys(all).map((name) => sql.identifier(name)), sql`, `)}) values (${sql.join(Object.values(all).map((value) => sql`${value}`), sql`, `)})`);
  return id;
}
/** This many days from today, for the company. */
const day = async (days: number) => (await run(sql`select ((now() at time zone timezone)::date + ${days}::int)::text as day from organizations where id = ${company.id}`))[0]!.day as string;
/** What is owed for a delivery of an order. */
async function owe(folio: string, days: number, cents: number, more = {}) {
  const order = await add('purchase_orders', { supplier_id: supplier, project_id: company.project, location_id: site, tax_rate: 0.16, status: 'received', folio, subtotal_cents: cents, tax_cents: 0, total_cents: cents });
  const reception = await add('receptions', { order_id: order, received_by: 'user', received_at: '2026-01-02T15:00:00Z' });
  return add('payables', { supplier_id: supplier, reception_id: reception, project_id: company.project, due_date: await day(days), subtotal_cents: cents, tax_cents: 0, total_cents: cents, ...more });
}
const list = async (query = '') => (await LIST(new Request(`https://app.test/${query}`))).json();
const folios = async (query = '') => (await list(query)).data.map((one: { order_folio: string; due: string }) => [one.order_folio, one.due]);
const read = async (id: string) => { const answer = await READ(new Request('https://app.test/'), { params: Promise.resolve({ id }) }); return { status: answer.status, body: await answer.json() }; };

test('what is owed goes by due date, with the totals of today', async () => {
  await owe('PED-1', 8, 100_00);
  await owe('PED-2', -1, 200_00);
  await owe('PED-3', 7, 400_00, { paid_cents: 150_00, status: 'partial' });
  await owe('PED-4', -9, 800_00, { paid_cents: 800_00, status: 'paid' });
  await owe('PED-5', -9, 900_00, { status: 'cancelled' });
  expect(await folios()).toEqual([['PED-2', 'overdue'], ['PED-3', 'soon'], ['PED-1', 'later']]);
  expect(await folios('?view=overdue')).toEqual([['PED-2', 'overdue']]);
  expect(await folios('?view=upcoming')).toEqual([['PED-3', 'soon'], ['PED-1', 'later']]);
  expect([await folios('?view=paid'), await folios('?view=cancelled')]).toEqual([[['PED-4', null]], [['PED-5', null]]]);
  const first = await list('?limit=2');
  expect(first).toMatchObject({ today: await day(0), totals: { pending: { count: 3, cents: 550_00 }, overdue: { count: 1, cents: 200_00 }, soon: { count: 1, cents: 250_00 } } });
  expect(await folios(`?limit=2&cursor=${first.next_cursor}`)).toEqual([['PED-1', 'later']]);
});

test('it is found by supplier, project or folio, and filtered by supplier and project', async () => {
  await owe('PED-7', 3, 100_00);
  for (const q of ['hidalgo', 'casa de prueba', 'ped-7']) expect(await folios(`?q=${encodeURIComponent(q)}`)).toHaveLength(1);
  expect(await folios('?q=arena')).toEqual([]);
  expect(await folios(`?supplier_id=${supplier}&project_id=${company.project}`)).toHaveLength(1);
  for (const other of ['supplier_id', 'project_id']) expect(await list(`?${other}=${randomUUID()}`)).toMatchObject({ data: [], totals: { pending: { count: 0, cents: 0 } } });
});

test('an account brings its order and its payments, also the cancelled ones', async () => {
  const id = await owe('PED-9', 3, 100_00, { paid_cents: 40_00, status: 'partial' });
  const payment = { payable_id: id, paid_on: '2026-01-05', amount_cents: 40_00, subtotal_cents: 40_00, tax_cents: 0, payment_method: 'transfer' };
  await add('payable_payments', payment);
  await add('payable_payments', { ...payment, paid_on: '2026-01-03', cancelled_at: '2026-01-04T10:00:00Z', cancel_reason: 'Rebotó' });
  expect((await read(id)).body).toMatchObject({ supplier: 'Concretos Hidalgo', order_folio: 'PED-9', project_name: 'Casa de prueba', pending_cents: 60_00, payments: [{ amount_cents: 40_00, cancelled_at: null }, { cancel_reason: 'Rebotó', cancelled_at: '2026-01-04T10:00:00.000Z' }] });
  expect([(await read(randomUUID())).status, (await read('x')).status]).toEqual([404, 404]);
});

test('only who pays sees it, and never what another company owes', async () => {
  const id = await owe('PED-9', 3, 100_00);
  for (const role of ['manager', 'resident'] as const) {
    await as(role);
    expect([(await read(id)).status, (await LIST(new Request('https://app.test/'))).status]).toEqual([403, 403]);
  }
  company = await createCompany(db);
  await as('admin');
  expect([(await read(id)).status, (await list('?view=all')).data]).toEqual([404, []]);
});

test('the list goes out as a file, with the filter that was asked', async () => {
  await owe('PED-1', 8, 100_00);
  await owe('PED-2', -1, 200_00);
  const lines = async (filters = {}) => (await (await EXPORT(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ type: 'payables', format: 'csv', filters }) }))).text()).trim().split('\r\n');
  expect(await lines()).toHaveLength(3);
  expect(await lines({ view: 'overdue' })).toEqual(['Proveedor,Pedido,Obra,Vence,Total,Saldo,Estado', `Concretos Hidalgo,PED-2,Casa de prueba,${await day(-1)},200.00,200.00,Vencida`]);
});
