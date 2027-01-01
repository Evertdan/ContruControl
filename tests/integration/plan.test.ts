import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as STATUS } from '@/app/api/projects/[id]/status/route';
import { POST as CREATE } from '@/app/api/projects/route';
import { POST as CONVERT } from '@/app/api/quotes/[id]/convert/route';
import { GET } from '@/app/api/settings/subscription/route';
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

const as = async (role: Role) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const plan = async () => { const answer = await GET(new Request('https://app.test/')); return { status: answer.status, body: await answer.json() }; };
const subscribe = (name: string) => run(sql`insert into subscriptions (id, organization_id, created_by, plan, status) values (${randomUUID()}, ${company.id}, 'system', ${name}, 'active')`);
const client = async () => (await run(sql`select client_id from projects where id = ${company.project}`))[0]!.client_id;
const add = (count: number) => run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select gen_random_uuid(), organization_id, 'user', client_id, 'Otra obra', location, contract_cents, tax_rate, start_date, execution_days from projects, generate_series(1, ${count}::int) where id = ${company.project}`);
async function create() {
  const answer = await CREATE(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), client_id: await client(), name: 'Casa nueva', location: 'Pachuca', start_date: '2026-01-05', execution_days: 30, contract_cents: 100_00, advance_rate: '0', payment_terms: null, members: [] }) }));
  return { status: answer.status, body: await answer.json() };
}
const move = async (status: string) => (await STATUS(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ status, reason: 'Motivo de prueba' }) }), { params: Promise.resolve({ id: company.project }) })).status;

test('a new company is in the trial for 30 days, and only the office sees the plan', async () => {
  const { body } = await plan();
  expect(body).toMatchObject({ plan: 'trial', status: 'trialing', trial_days_left: 30, limits: { users: 10, projects: 15 }, usage: { projects: 1 } });
  expect(body.plans).toMatchObject([{ id: 'independent', price_cents: 399_00 }, { id: 'builder', price_cents: 1_199_00 }, { id: 'company', price_cents: 2_999_00, projects: null }]);
  await run(sql`insert into team_members (id, organization_id, created_by, email, role, status) values (${randomUUID()}, ${company.id}, 'user', 'a@ejemplo.test', 'resident', 'pending'), (${randomUUID()}, ${company.id}, 'user', 'b@ejemplo.test', 'resident', 'revoked')`);
  expect((await plan()).body.usage.users).toBe(body.usage.users + 1);
  await subscribe('company');
  expect((await plan()).body).toMatchObject({ plan: 'company', status: 'active', trial_days_left: null, limits: { users: 30, projects: null } });
  await as('resident');
  expect((await plan()).status).toBe(403);
});

test('a full plan refuses another project, and keeps the ones that there are', async () => {
  const quote = randomUUID();
  await subscribe('independent');
  await add(2);
  expect((await create()).status).toBe(201);
  expect(await create()).toMatchObject({ status: 402, body: { error: { code: 'PLAN_LIMIT_REACHED', message: 'Tu plan incluye 4 obras activas. Para agregar otra, termina o suspende una obra.' } } });
  expect((await plan()).body.usage.projects).toBe(4);
  expect(await move('suspended')).toBe(200);
  expect((await create()).status).toBe(201);
  expect(await move('active')).toBe(402);
  await run(sql`insert into quotes (id, organization_id, created_by, client_id, project_name, tax_rate, status, folio, items_cents, subtotal_cents, total_cents) values (${quote}, ${company.id}, 'user', ${await client()}, 'Casa cotizada', 0, 'accepted', 'COT-1', 10000, 10000, 10000)`);
  const convert = async () => (await CONVERT(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ location: 'Pachuca', start_date: '2026-01-05', execution_days: 30, members: [] }) }), { params: Promise.resolve({ id: quote }) })).status;
  expect(await convert()).toBe(402);
  expect(await run(sql`select 1 from projects where quote_id = ${quote}`)).toEqual([]);
  await add(3); // more than what fits, as after a change to a smaller plan
  expect((await plan()).body.usage.projects).toBe(7);
  await run(sql`update projects set name = 'Otra' where id = ${company.project}`);
  expect(await move('cancelled')).toBe(200);
});

test('a full plan says what can be done: with the keys of the provider, hiring one in the trial', async () => {
  const keys = (key: string) => { vi.stubEnv('BILLING_SECRET_KEY', key); vi.stubEnv('BILLING_WEBHOOK_SECRET', key && 'whsec_x'); vi.stubEnv('DEMO_DATA', key && 'yes'); };
  const said = async () => (await create()).body.error.message;
  await add(14);
  try {
    expect(await said()).toBe('Tu plan incluye 15 obras activas. Para agregar otra, termina o suspende una obra.');
    keys('fake');
    expect(await said()).toBe('Tu prueba incluye 15 obras activas. Para agregar otra, termina o suspende una obra, o un Admin puede contratar un plan con más en Ajustes, en Plan y pago.');
    await run(sql`update organizations set closure_requested_at = now() where id = ${company.id}`);
    expect(await said()).toBe('Tu prueba incluye 15 obras activas. Para agregar otra, termina o suspende una obra. Para contratar un plan con más, primero hay que cancelar el cierre de la cuenta.');
    await run(sql`update organizations set closure_requested_at = null where id = ${company.id}`);
    // The plan that is hired can be changed while it goes on.
    await run(sql`insert into subscriptions (id, organization_id, created_by, plan, status, provider_subscription_id) values (${randomUUID()}, ${company.id}, 'system', 'builder', 'active', ${`sub_${randomUUID()}`})`);
    expect(await said()).toBe('Tu plan incluye 15 obras activas. Para agregar otra, termina o suspende una obra, o un Admin puede cambiar a un plan con más en Ajustes, en Plan y pago.');
    await run(sql`update subscriptions set status = 'cancelled', current_period_ends_at = now() + interval '3 days'`);
    expect(await said()).toBe('Tu plan incluye 15 obras activas. Para agregar otra, termina o suspende una obra.');
  } finally { keys(''); }
});

test('without a plan, what is refused says where to hire one only if it can be done', async () => {
  const keys = (key: string) => { vi.stubEnv('BILLING_SECRET_KEY', key); vi.stubEnv('BILLING_WEBHOOK_SECRET', key && 'whsec_x'); vi.stubEnv('DEMO_DATA', key && 'yes'); };
  await run(sql`insert into subscriptions (id, organization_id, created_by, plan, status, trial_ends_at) values (${randomUUID()}, ${company.id}, 'system', 'trial', 'trialing', now() - interval '1 day')`);
  try {
    expect(await create()).toMatchObject({ status: 402, body: { error: { message: expect.stringContaining('todavía no se puede contratar desde la app') } } });
    keys('fake');
    expect(await create()).toMatchObject({ status: 402, body: { error: { code: 'SUBSCRIPTION_READ_ONLY', message: 'Tu plan terminó. Puedes consultar y exportar; para capturar se necesita un plan activo. Un Admin puede verlo en Ajustes, en Plan y pago.' } } });
  } finally { keys(''); }
});

test('two at the same time do not both take the last place', async () => {
  await subscribe('independent');
  await add(2);
  expect((await Promise.all([create(), create()])).map(({ status }) => status).sort()).toEqual([201, 402]);
});
