import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as SUMMARY } from '@/app/api/clients/[id]/summary/route';
import { GET as LIST } from '@/app/api/clients/route';
import { POST as PAY } from '@/app/api/receivables/[id]/payments/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let [client, other] = ['', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  client = (await run(sql`update projects set contract_cents = 53125000 where id = ${company.project} returning client_id`))[0]!.client_id as string;
  other = await project('Bodega', 'suspended', 1_000_000_00);
  await project('Cancelada', 'cancelled', 9_000_000_00);
  await as('admin');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function project(name: string, status: string, cents: number) {
  const id = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days, status) select ${id}, organization_id, 'user', client_id, ${name}, location, ${cents}, 0.16, '2025-01-05', 30, ${status} from projects where id = ${company.project}`);
  return id;
}
async function account(cents: number, due: string, projectId: string = company.project) {
  const id = randomUUID();
  await run(sql`insert into receivables (id, organization_id, created_by, client_id, debtor_name, project_id, source_type, description, due_date, subtotal_cents, tax_cents, total_cents) values (${id}, ${company.id}, 'user', ${client}, 'Cliente', ${projectId}, 'advance', 'Anticipo', ${due}, ${cents}, ${Math.round(cents * 0.16)}, ${cents + Math.round(cents * 0.16)})`);
  return id;
}
const pay = async (id: string, amount_cents: number, withheld_cents = 0) => expect((await PAY(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), amount_cents, withheld_cents, paid_on: '2026-01-06', payment_method: 'transfer' }) }), { params: Promise.resolve({ id }) })).status).toBe(201);
const summary = async (id = client) => { const answer = await SUMMARY(new Request('https://app.test/'), { params: Promise.resolve({ id }) }); return { status: answer.status, body: await answer.json() }; };
const list = async (query = '') => (await LIST(new Request(`https://app.test/${query}`))).json();

test('it brings the contract without VAT, what is owed today, projects, quotes and payments', async () => {
  await pay(await account(265_625_00, '2026-01-05'), 308_125_00);
  await account(100_00, '2026-01-29');
  await account(50_00, '2999-01-29');
  await run(sql`insert into quotes (id, organization_id, created_by, client_id, project_name, validity_days, markup_rate, tax_rate, status, folio, items_cents, subtotal_cents, total_cents, sent_at, expires_on) values (${randomUUID()}, ${company.id}, 'user', ${client}, 'Casa residencial', 30, 0, 0, 'accepted', 'COT-2025-0110', 61625000, 61625000, 61625000, now(), '2999-01-01'), (${randomUUID()}, ${company.id}, 'user', null, 'De nadie', 30, 0, 0, 'draft', null, 0, 0, 0, null, null)`);
  const { body } = await summary();
  expect(body).toMatchObject({ contract_cents: 1_531_250_00, collected_cents: 265_625_00, pending_cents: 174_00, overdue_cents: 116_00, next_due_date: '2026-01-29', client_since: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  expect(body.projects.map(({ name, status }: Record<string, string>) => [name, status])).toEqual(expect.arrayContaining([['Casa de prueba', 'active'], ['Bodega', 'suspended'], ['Cancelada', 'cancelled']]));
  expect(body.projects.find(({ id }: { id: string }) => id === company.project)).toMatchObject({ contract_cents: 531_250_00, collected_cents: 265_625_00, financial_progress: '0.5', physical_progress: null });
  expect(body.quotes).toMatchObject([{ folio: 'COT-2025-0110', project_name: 'Casa residencial', status: 'accepted', total_cents: 616_250_00 }]);
  expect(body.payments).toMatchObject([{ occurred_on: '2026-01-06', total_cents: 308_125_00 }]);
});

test('what the client withheld is said apart: it was not collected and is not owed', async () => {
  await pay(await account(10_000_00, '2026-01-05'), 11_475_00, 125_00);
  expect((await summary()).body).toMatchObject({ collected_cents: 9_875_00, withheld_cents: 125_00, pending_cents: 0, payments: [{ total_cents: 11_475_00 }] });
  expect((await list()).totals.balance_cents).toBe(0);
});

test('the list adds up what was agreed and what is owed, of the whole filter', async () => {
  await account(100_00, '2026-01-29');
  await run(sql`insert into clients (id, organization_id, created_by, name, contact_name, phone) values (${randomUUID()}, ${company.id}, 'user', 'Sin obras', 'Ana', '7715550102')`);
  const all = await list('?limit=1');
  expect(all.totals).toEqual({ count: 2, contract_cents: 1_531_250_00, balance_cents: 116_00 });
  expect((await list()).data[0]).toMatchObject({ name: 'Cliente ficticio', active_projects: 1, suspended_projects: 1, contract_cents: 1_531_250_00, balance_cents: 116_00 });
  expect((await list('?balance=owed')).totals.count).toBe(1);
});

test('a manager sees the money of their projects, and a resident no client', async () => {
  const [own, hidden] = [await account(200_00, '2026-01-29'), await account(900_00, '2026-01-29', other)];
  await pay(hidden, 500_00);
  for (let cents = 1; cents <= 22; cents++) await pay(own, cents);
  await as('manager');
  const { body } = await summary();
  expect(body).toMatchObject({ contract_cents: 531_250_00, pending_cents: 232_00 - 253, projects: [{ id: company.project }] });
  expect(body.payments).toHaveLength(20);
  expect(body.payments.every(({ total_cents }: { total_cents: number }) => total_cents <= 22)).toBe(true);
  expect((await list()).totals).toMatchObject({ contract_cents: 531_250_00, balance_cents: 232_00 - 253 });
  expect((await summary(randomUUID())).status).toBe(404);
  await as('resident');
  expect((await summary()).status).toBe(403);
});
