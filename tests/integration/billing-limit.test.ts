import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as START } from '@/app/api/dashboard/route';
import { GET as PLAN } from '@/app/api/settings/subscription/route';
import { announceRenewals, sendRenewalMail } from '@/core/billing/application/announce-renewals';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import type { FakeBilling } from '@/lib/server/billing/fake';
import { reportError } from '@/lib/server/monitor';
import { currentIdentity } from '@/lib/server/session';
import { DAY, hire, inDays, notify, startBilling } from './billing';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
vi.mock('@/lib/server/monitor', () => ({ reportError: vi.fn() }));
vi.mock('@/db/organizations', async (original) => ({ ...(await original<object>()), organizationIds: async () => [company.id] }));
vi.mock('@/lib/server/billing', () => ({ billingProvider: vi.fn() }));

const db = createDatabase(process.env.INTEGRATION_DATABASE_URL!);
let company: Awaited<ReturnType<typeof createCompany>>;
let billing: FakeBilling;
let plan: string;
let admins: string[];
let mails: string[];
beforeAll(async () => { await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!); vi.stubEnv('DATABASE_URL', process.env.INTEGRATION_DATABASE_URL!); });
beforeEach(async () => {
  vi.mocked(reportError).mockClear();
  [billing, mails, company] = [startBilling(), [], await createCompany(db)];
  admins = [await as('admin')];
  plan = await hire(db, billing, company);
  expect(await notify(plan)).toBe(200);
});
afterAll(() => db.$client.end());

const as = async (role: Role) => { const one = await signIn(company, role); vi.mocked(currentIdentity).mockResolvedValue(one); return one.userId; };
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
/** Six in the morning in UTC: the first moment of that day in Mexico, and the last hour of the day before in Tijuana. */
const first = '2031-03-20T06:00:00.000Z';
const renewsAt = async (more: Parameters<FakeBilling['change']>[1]) => { billing.change(plan, more); expect(await notify(plan)).toBe(200); };
/** What runs every hour. Without `isSent`, every mailbox refuses. */
async function everyHour(now: Date, isSent = false) {
  await announceRenewals(db, now);
  for (const userId of admins) await sendRenewalMail({ organizationId: company.id, userId }, db, async ({ to }) => { if (!isSent) throw new Error('refused'); mails.push(to); }, now).catch(() => {});
}
/** Noon in Mexico, this many days after the first date of the charge. */
const day = (count: number, from = first) => new Date(Date.parse(from) + count * DAY + DAY / 2);
/** How many days the charge waited. */
const waited = (from = first) => (Date.parse(billing.subscriptions.get(plan)!.endsAt) - Date.parse(from)) / DAY;
const reported = () => vi.mocked(reportError).mock.calls.map(([error]) => (error as Error).message);
const limit = 'A charge that could not be announced reached the last day that it can wait';
const ends = async () => (await run(sql`select summary from audit_log where changes @> '{"renewal_mail":{"to":"limit"}}'::jsonb order by created_at`)).map(({ summary }) => summary);

beforeEach(() => renewsAt({ endsAt: first }));

test('it waits one day more each day up to 15, then it is charged on its day, and that is reported and written once', async () => {
  for (let count = -7; count <= 10; count += 1) {
    await everyHour(day(count));
    expect(waited(), `day ${count}`).toBe(Math.max(0, count + 5));
  }
  expect([reported().filter((one) => one === limit), await ends()]).toEqual([[], []]);
  // Another price and another plan in between are the same charge.
  await renewsAt({ plan: 'independent', totalCents: 46284 });
  for (const count of [11, 11, 12, 13, 14]) await everyHour(day(count));
  expect(waited()).toBe(15);
  expect(reported().filter((one) => one === limit)).toHaveLength(1);
  expect(await ends()).toEqual(['El cobro del plan del 4 abr 2031 ya no se pospone: esperó 15 días sin que se pudiera avisar por correo.']);
  // The next month starts from zero.
  billing.renew(plan);
  await notify(plan);
  const next = billing.subscriptions.get(plan)!.endsAt;
  for (const count of [-4, -3]) await everyHour(day(count, next));
  expect(waited(next)).toBe(2);
});

test('a change of price in the middle does not start the days again, and one email that leaves ends the wait', async () => {
  for (let count = -4; count <= 4; count += 1) await everyHour(day(count));
  await renewsAt({ totalCents: 200000 });
  for (let count = 5; count <= 7; count += 1) await everyHour(day(count));
  expect(waited()).toBe(12);
  admins.push((await signIn(company, 'admin')).userId);
  await everyHour(day(8), true);
  expect([waited(), mails.sort()]).toEqual([13, admins.map((id) => `${id}@ejemplo.test`).sort()]);
  for (const count of [9, 10, 11, 12]) await everyHour(day(count));
  expect([waited(), await ends(), reported().includes(limit)]).toEqual([13, [], false]);
});

test('the days are those of the company, also if its time zone changes while the charge waits', async () => {
  await db.execute(sql`update organizations set timezone = 'America/Tijuana' where id = ${company.id}`);
  for (let count = -6; count <= 3; count += 1) await everyHour(day(count));
  await db.execute(sql`update organizations set timezone = 'America/Mexico_City' where id = ${company.id}`);
  for (let count = 4; count <= 14; count += 1) await everyHour(day(count));
  expect(waited()).toBe(15);
});

test('every Admin sees in the app the day and the total while no email left, and nobody else does', async () => {
  const look = async () => Promise.all([START(new Request('https://app.test/')), PLAN(new Request('https://app.test/'))].map(async (answer) => (await (await answer).json()).postponed_charge));
  const charge = inDays(3);
  await renewsAt({ endsAt: charge });
  expect(await look()).toEqual([null, null]);
  await everyHour(new Date());
  const shown = { day: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), total_cents: 139084 };
  expect([waited(charge.slice(0, 19) + 'Z'), await look()]).toEqual([2, [shown, shown]]);
  admins.push(await as('admin'));
  expect(await look()).toEqual([shown, shown]);
  await renewsAt({ totalCents: null });
  expect(await look()).toEqual([{ ...shown, total_cents: null }, { ...shown, total_cents: null }]);
  await renewsAt({ totalCents: 139084 });
  for (const role of ['manager', 'accountant'] as const) { await as(role); expect((await look())[0]).toBeNull(); }
  await as('manager');
  expect(await look()).toEqual([null, null]);
  await as('admin');
  await billing.cancel(plan, 'period_end');
  await notify(plan);
  expect(await look()).toEqual([null, null]);
  await billing.resume(plan);
  await notify(plan);
  await everyHour(new Date(), true);
  expect([mails.length, await look()]).toEqual([2, [null, null]]);
  await renewsAt({ totalCents: 347884 }); // the emails work, so another total is no reason to say that they do not
  expect(await look()).toEqual([null, null]);
});
