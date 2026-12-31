import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET } from '@/app/api/search/route';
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
beforeEach(async () => {
  company = await createCompany(db);
  await as('admin');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query)).then(({ rows }) => rows);
const add = async (table: string, fields: Record<string, unknown>) => {
  const row = { id: randomUUID(), organization_id: company.id, created_by: 'user', ...fields };
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(Object.keys(row).map((name) => sql.identifier(name)), sql`, `)}) values (${sql.join(Object.values(row).map((value) => sql`${value}`), sql`, `)})`);
  return row.id;
};
const read = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const search = async (q: string) => read(await GET(new Request(`https://app.test/?${new URLSearchParams({ q })}`)));
const client = (name: string, more = {}) => add('clients', { name, contact_name: 'Laura', phone: '7715550101', ...more });
const project = (name: string, client_id: string) => add('projects', { client_id, name, location: 'Pachuca', contract_cents: 100, tax_rate: '0.16', start_date: '2026-01-10', execution_days: 90 });
const quote = (client_id: string, folio: string) => add('quotes', { client_id, folio, project_name: 'Casa residencial', status: 'accepted', tax_rate: '0.16', cost_cents: 100, items_cents: 100, subtotal_cents: 100, tax_cents: 16, total_cents: 116, expires_on: '2026-02-26', sent_at: '2026-01-27T12:00:00Z' });
const names = ({ data }: { data: { name: string }[] }) => data.map(({ name }) => name);

test('it finds clients, projects, quotes and suppliers by text, folio or phone', async () => {
  const garcia = await client('Familia García');
  const id = await project('Casa del lago', garcia);
  await quote(garcia, 'COT-2026-0025');
  await add('suppliers', { name: 'Materiales Garcia', phone: '7715550199', city: 'Pachuca' });
  await add('suppliers', { name: 'García cerrado', archived_at: '2026-01-01' });
  await client('García archivado', { archived_at: '2026-01-01' });
  const { body } = await search(' GARCIA ');
  expect(body).toEqual({
    projects: { data: [{ id, name: 'Casa del lago', client_name: 'Familia García', status: 'active', physical_progress: null }], has_more: false },
    clients: { data: [{ id: garcia, name: 'Familia García', phone: '7715550101' }], has_more: false },
    quotes: { data: [{ id: expect.any(String), folio: 'COT-2026-0025', project_name: 'Casa residencial', client_name: 'Familia García', status: 'accepted', total_cents: 116 }], has_more: false },
    suppliers: { data: [{ id: expect.any(String), name: 'Materiales Garcia', phone: '7715550199', city: 'Pachuca' }], has_more: false },
    estimates: { data: [], has_more: false }, orders: { data: [], has_more: false },
  });
  const byFolio = (await search('2026-0025')).body;
  expect([byFolio.quotes.data.length, byFolio.clients.data.length, byFolio.projects.data.length]).toEqual([1, 0, 0]);
  const byPhone = (await search('771 555 01')).body;
  expect([names(byPhone.clients), names(byPhone.suppliers)]).toEqual([['Familia García'], ['Materiales Garcia']]);
  expect(names((await search('+52 771 555 0199')).body.suppliers)).toEqual(['Materiales Garcia']);
});

test('each role finds only what it can see', async () => {
  const garcia = await client('Familia García');
  await project('Casa García', garcia);
  await run(sql`update projects set name = 'García norte' where id = ${company.project}`);
  await quote(garcia, 'COT-2026-0025');
  await add('suppliers', { name: 'Materiales García' });
  const count = async () => Object.entries((await search('garcía')).body).map(([kind, { data }]: [string, any]) => `${kind} ${data.length}`); // eslint-disable-line @typescript-eslint/no-explicit-any
  expect(await count()).toEqual(['projects 2', 'clients 1', 'quotes 1', 'suppliers 1', 'estimates 0', 'orders 0']);
  await as('accountant', []);
  expect(await count()).toEqual(['projects 2', 'clients 1', 'quotes 1', 'suppliers 1', 'estimates 0', 'orders 0']);
  await as('manager');
  expect(await count()).toEqual(['projects 1', 'clients 1', 'quotes 1', 'suppliers 1', 'estimates 0', 'orders 0']);
  await as('resident');
  expect(await count()).toEqual(['projects 1', 'clients 0', 'quotes 0', 'suppliers 1', 'estimates 0', 'orders 0']);
  const [mine, other] = [company, await createCompany(db)];
  company = other;
  await as('admin');
  expect(await count()).toEqual(['projects 0', 'clients 0', 'quotes 0', 'suppliers 0', 'estimates 0', 'orders 0']);
  company = mine;
});

test('it says when there are more, and signs of a pattern are only text', async () => {
  for (let i = 0; i < 6; i += 1) { await client(`Obra ${i} 100%`); await add('suppliers', { name: `Obra ${i}` }); }
  const { clients, suppliers } = (await search('obra')).body;
  expect([suppliers.data.length, suppliers.has_more]).toEqual([5, true]);
  expect([names(clients), clients.has_more]).toEqual([['Obra 0 100%', 'Obra 1 100%', 'Obra 2 100%', 'Obra 3 100%', 'Obra 4 100%'], true]);
  expect((await search('0%')).body.clients.has_more).toBe(true);
  expect((await search('%%')).body.clients.data).toEqual([]);
  for (const q of ['', ' a ', 'a'.repeat(101)]) expect((await search(q)).body.error.fields).toHaveProperty('q');
  expect((await search('a\u0000b')).body.error.fields).toHaveProperty('q');
});

test('it finds estimates and orders by folio, and hides what the resident cannot see', async () => {
  const garcia = await client('Familia García');
  const theirs = await project('Casa García', garcia);
  const estimate = (project_id: string, folio: string) => add('estimates', { project_id, folio, status: 'sent', issue_date: '2026-01-17', due_date: '2026-01-24', tax_rate: '0.16', subtotal_cents: 100, tax_cents: 16, total_cents: 116 });
  const mine = await estimate(company.project, 'EST-2026-0003');
  await estimate(theirs, 'EST-2026-0004');
  const supplier_id = await add('suppliers', { name: 'Aceros del norte' });
  const [place] = await run(sql`select id from inventory_locations where project_id = ${company.project}`);
  const order = await add('purchase_orders', { supplier_id, location_id: place!.id, project_id: company.project, folio: 'PED-2026-0007', status: 'approved', subtotal_cents: 100, tax_cents: 16, total_cents: 116, tax_rate: '0.16' });
  expect((await search('est-2026')).body.estimates.data).toHaveLength(2);
  expect((await search('0007')).body.orders.data).toEqual([expect.objectContaining({ id: order, folio: 'PED-2026-0007', supplier: 'Aceros del norte', status: 'approved', total_cents: 116 })]);
  await run(sql`update projects set name = 'Casa García' where id = ${company.project}`);
  await as('resident');
  // How much is done tells what was agreed, which a resident does not see.
  expect((await search('casa garc')).body.projects.data).toEqual([{ id: company.project, name: 'Casa García', client_name: expect.any(String), status: 'active' }]);
  const { data } = (await search('est-2026')).body.estimates;
  expect(data).toEqual([expect.objectContaining({ id: mine, folio: 'EST-2026-0003' })]);
  expect(data[0]).not.toHaveProperty('total_cents');
});
