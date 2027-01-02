import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as CANCEL } from '@/app/api/settings/subscription/cancel/route';
import { POST as CHECKOUT } from '@/app/api/settings/subscription/checkout/route';
import { GET as PLAN } from '@/app/api/settings/subscription/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import type { FakeBilling } from '@/lib/server/billing/fake';
import { currentIdentity } from '@/lib/server/session';
import { notify, startBilling } from './billing';
import { createCompany, reason, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
vi.mock('@/lib/server/billing', () => ({ billingProvider: vi.fn() }));

const [url, ownerUrl] = [process.env.INTEGRATION_DATABASE_URL!, process.env.INTEGRATION_DATABASE_ADMIN_URL!];
// Only the owner of the tables can move the date or read what is kept.
const [db, owner] = [createDatabase(url), createDatabase(ownerUrl)];
let company: Awaited<ReturnType<typeof createCompany>>;
let billing: FakeBilling;
let person: { userId: string };
/** The plan that Ana hired and paid, as the provider calls it. */
let hired: string;
beforeAll(async () => { await applyMigrations(ownerUrl); vi.stubEnv('DATABASE_URL', url); });
beforeEach(async () => {
  billing = startBilling();
  company = await createCompany(db);
  const identity = await signIn(company, 'admin');
  person = identity;
  vi.mocked(currentIdentity).mockResolvedValue(identity);
  await db.execute(sql`insert into auth_users (id, name, email, email_verified, phone, terms_version, terms_accepted_at, terms_ip) values (${person.userId}, 'Ana Torres', ${`${person.userId}@ejemplo.test`}, true, '7715550100', '2026-12', now(), '192.0.2.7')`);
  await company.run((tx) => tx.execute(sql`insert into subscriptions (id, organization_id, created_by, plan, status, trial_ends_at) values (${randomUUID()}, ${company.id}, 'system', 'trial', 'trialing', now() - interval '1 day')`));
  const { plans } = await (await PLAN(request())).json();
  await CHECKOUT(request({ id: randomUUID(), plan: 'builder', total_cents: plans[1].total_cents, first_charge_at: null, accepts_charges: true }));
  hired = billing.pay([...billing.checkouts.keys()][0]!);
  await notify(hired);
  await owner.execute(sql`update organizations set closure_requested_at = now() - interval '31 days', closure_requested_by = ${person.userId}, erasure_started_at = now() where id = ${company.id}`);
});
afterAll(() => Promise.all([db.$client.end(), owner.$client.end()]));

const request = (body?: object) => new Request('https://app.test/', { method: body ? 'POST' : 'GET', headers: { 'x-forwarded-for': '203.0.113.7' }, ...(body && { body: JSON.stringify(body) }) });
const end = async () => { await billing.cancel(hired, 'now'); await notify(hired); };
const erase = () => company.run((tx) => tx.execute(sql`select erase_organization(${company.id})`));
const rows = async (query: ReturnType<typeof sql>) => (await owner.execute(query)).rows;
const kept = (kind: string) => rows(sql`select company_name, record from kept_billing where company_id = ${company.id} and kind = ${kind} order by kept_at`);
const left = () => rows(sql`select (select count(*)::int from organizations where id = ${company.id}) as companies, (select count(*)::int from auth_users where id = ${person.userId}) as people, (select count(*)::int from closed_accounts where id = ${company.id}) as records, (select count(*)::int from kept_acceptances where user_id = ${person.userId}) as acceptances`);
const payment = { provider_invoice_id: expect.any(String), subtotal_cents: 119900, tax_cents: 19184, total_cents: 139084, paid_at: expect.any(String), period_starts_at: expect.any(String), period_ends_at: expect.any(String), created_at: expect.any(String), created_by: 'system' };

test('a company whose plan is alive keeps everything; later it goes with its people, its record and its files to look for', async () => {
  expect(await reason(erase())).toBe('PLAN_STILL_ALIVE');
  expect([await left(), await kept('consent')]).toEqual([[{ companies: 1, people: 1, records: 0, acceptances: 0 }], []]);
  await end();
  await erase();
  expect(await left()).toEqual([{ companies: 0, people: 0, records: 1, acceptances: 1 }]);
  expect(await rows(sql`select 1 from files_to_erase() as id where id = ${company.id}`)).toHaveLength(1);
});

test('of who allowed the charges only the consent stays, without their name, email or address', async () => {
  await end();
  await erase();
  const [consents, payments] = [await kept('consent'), await kept('payment')];
  expect(consents).toEqual([{ company_name: 'Constructora ficticia', record: { plan: 'builder', subtotal_cents: 119900, tax_cents: 19184, total_cents: 139084, frequency: 'month', first_charge_at: null, accepted_text: expect.stringContaining('Autorizo'), created_by: person.userId, created_at: expect.any(String) } }]);
  expect(payments).toEqual([{ company_name: 'Constructora ficticia', record: payment }]);
  expect(JSON.stringify([consents, payments])).not.toMatch(/Ana|Torres|@|203\.0\.113\.7/);
  // The app neither reads nor changes it.
  expect((await db.execute(sql`select 1 from kept_billing`)).rows).toEqual([]);
  expect([(await db.execute(sql`delete from kept_billing`)).rowCount, (await db.execute(sql`update kept_billing set company_name = 'x'`)).rowCount]).toEqual([0, 0]);
  expect(await reason(db.execute(sql`insert into kept_billing (id, company_id, company_name, kind, record) values (${randomUUID()}, ${company.id}, 'x', 'consent', '{}')`))).toContain('row-level security');
});

test('a payment that is known after the company was erased is kept once, ends its plan and does not bring anything back', async () => {
  await end();
  await erase();
  billing.change(hired, { state: 'paid', endedAt: null });
  billing.charge(hired, 139084);
  expect([await notify(hired), billing.subscriptions.get(hired)!.state]).toEqual([200, 'over']);
  expect([await notify(hired), await notify(hired)]).toEqual([200, 200]);
  expect((await kept('payment')).map(({ record }) => record)).toEqual([payment, payment]);
  expect(await left()).toEqual([{ companies: 0, people: 0, records: 1, acceptances: 1 }]);
  // One that we did not erase has nothing to keep, and its plan is not ours to end.
  const nobody = randomUUID();
  billing.change(hired, { organizationId: nobody, state: 'paid', endedAt: null });
  expect([await notify(hired), billing.subscriptions.get(hired)!.state]).toEqual([200, 'paid']);
  expect(await rows(sql`select 1 from kept_billing where company_id = ${nobody}`)).toEqual([]);
});

/** As the app, with any text it may send. */
const late = (id: string, customer: string, more: object = {}) => db.execute(sql`select keep_late_payments(${id}, ${customer}, ${JSON.stringify([{ provider_invoice_id: 'in_late', subtotal_cents: 100, tax_cents: 16, total_cents: 116, paid_at: '2027-01-02T00:00:00Z', period_starts_at: '2027-01-02T00:00:00Z', period_ends_at: '2027-02-02T00:00:00Z', ...more }])}::jsonb) as kept`).then(({ rows: [one] }) => one!.kept, (error) => error.cause?.message);

test('the app can only add a payment to an erased company, naming its customer, whole and once', async () => {
  const customer = billing.subscriptions.get(hired)!.customerId;
  const invoice = `in_${randomUUID()}`;
  expect(await late(company.id, customer, { provider_invoice_id: invoice })).toBe(false); // it is still here
  await end();
  await erase();
  const other = await createCompany(db);
  expect([await late(other.id, customer, { provider_invoice_id: invoice }), await late(randomUUID(), customer, { provider_invoice_id: invoice }), await late(company.id, 'cus_other', { provider_invoice_id: invoice })]).toEqual([false, false, false]);
  for (const wrong of [{ provider_invoice_id: null }, { total_cents: 117 }, { total_cents: null }, { subtotal_cents: 0, tax_cents: 0, total_cents: 0 }, { paid_at: null }]) expect(await late(company.id, customer, { provider_invoice_id: invoice, ...wrong })).toBe('INVALID_PAYMENT');
  expect(await kept('payment')).toHaveLength(1);
  for (let i = 0; i < 2; i += 1) expect(await late(company.id, customer, { provider_invoice_id: invoice, total_cents: 116, company_name: 'x', kind: 'consent' })).toBe(true);
  expect((await kept('payment')).slice(1)).toEqual([{ company_name: 'Constructora ficticia', record: { ...payment, provider_invoice_id: invoice, subtotal_cents: 100, tax_cents: 16, total_cents: 116 } }]);
});

test('a notice of an erased company with another customer keeps and ends nothing', async () => {
  await end();
  await erase();
  billing.change(hired, { customerId: 'cus_other', state: 'paid', endedAt: null });
  billing.charge(hired, 139084);
  expect([await notify(hired), billing.subscriptions.get(hired)!.state]).toEqual([200, 'paid']);
  expect(await kept('payment')).toHaveLength(1);
});

test('a payment that arrives while the company is being erased is not lost', async () => {
  await end();
  billing.charge(hired, 139084);
  let notice!: Promise<number>;
  await company.run(async (tx) => {
    await tx.execute(sql`select erase_organization(${company.id})`);
    notice = notify(hired); // not saved yet, so the company still seems to be there
    await new Promise((resolve) => setTimeout(resolve, 1_500));
  });
  expect(await notice).toBe(200);
  expect(await kept('payment')).toHaveLength(2);
});

test('once the erasing began only the provider changes the plan: its payment is saved and the company stays read only', async () => {
  billing.charge(hired, 139084);
  expect(await notify(hired)).toBe(200);
  const saved = async () => (await company.run((tx) => tx.execute(sql`select (select count(*)::int from subscription_payments) as payments, closure_requested_at is not null and erasure_started_at is not null as is_closing from organizations where id = ${company.id}`))).rows;
  expect(await saved()).toEqual([{ payments: 2, is_closing: true }]);
  const answer = await CANCEL(request({}));
  expect([answer.status, (await answer.json()).error.code, billing.subscriptions.get(hired)!.cancelsAt]).toEqual([402, 'SUBSCRIPTION_READ_ONLY', null]);
  expect((await CHECKOUT(request({ id: randomUUID(), plan: 'builder', total_cents: 139084, first_charge_at: null, accepts_charges: true }))).status).toBe(402);
});
