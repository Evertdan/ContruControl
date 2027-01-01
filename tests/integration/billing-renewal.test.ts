import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { announceRenewals, sendRenewalMail } from '@/core/billing/application/announce-renewals';
import { formatDay, todayIn } from '@/core/shared/dates';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import type { Tasks } from '@/db/tasks';
import { billingProvider } from '@/lib/server/billing';
import type { FakeBilling } from '@/lib/server/billing/fake';
import { reportError } from '@/lib/server/monitor';
import { DAY, hire, inDays, notify, second, startBilling } from './billing';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/monitor', () => ({ reportError: vi.fn() }));
// The files share a database: only the companies of this provider are looked at.
vi.mock('@/db/organizations', async (original) => ({ ...(await original<object>()), organizationIds: async () => [...new Set([...billing.checkouts.values()].map(({ order }) => order.organizationId))] }));
vi.mock('@/lib/server/billing', () => ({ billingProvider: vi.fn() }));

const [url, ownerUrl] = [process.env.INTEGRATION_DATABASE_URL!, process.env.INTEGRATION_DATABASE_ADMIN_URL!];
const db = createDatabase(url);
type Mail = { to: string; subject: string; text: string };
let company: Awaited<ReturnType<typeof createCompany>>;
let billing: FakeBilling;
let plan: string;
let admin: string;
let mails: Mail[];
beforeAll(async () => { await applyMigrations(ownerUrl); vi.stubEnv('DATABASE_URL', url); vi.stubEnv('APP_URL', 'https://app.test'); });
beforeEach(async () => {
  vi.mocked(reportError).mockClear();
  [billing, mails] = [startBilling(), []];
  company = await createCompany(db);
  admin = (await signIn(company, 'admin')).userId;
  plan = await hire(db, billing, company);
  expect(await notify(plan)).toBe(200);
});
afterAll(() => db.$client.end());

const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
/** The renewal is at six in the morning in UTC: the first moment of that day in Mexico. */
const renewal = '2031-03-20T06:00:00.000Z';
const renewsAt = async (endsAt: string) => { billing.change(plan, { endsAt }); expect(await notify(plan)).toBe(200); };
/** The last minute of a day in Mexico, this many calendar days before the renewal. */
const before = (days: number) => new Date(Date.parse(renewal) - days * DAY + DAY - 60_000);
const plus = (days: number) => new Date(Date.parse(renewal) + days * DAY).toISOString();
const send = async (mail: Mail) => void mails.push(mail);
const tasks = async () => (await run(sql`select id, data from pgboss.job where name = 'renewal.mail' and data ->> 'organizationId' = ${company.id} and state = 'created' order by created_on`)) as { id: string; data: Tasks['renewal.mail'] }[];
/** What the queue does with each one. */
async function work(now: Date, sender = send) {
  for (const { id, data } of await tasks()) {
    const state = await sendRenewalMail(data, db, sender, now).then(() => 'completed', () => 'failed');
    await run(sql`update pgboss.job set state = ${state}::pgboss.job_state where id = ${id}`);
  }
}
async function everyHour(now: Date, sender = send) { await announceRenewals(db, now); await work(now, sender); }
const reported = () => vi.mocked(reportError).mock.calls.map(([error]) => (error as Error).message);
const late = 'A renewal was not announced in time';
const fails = async () => { throw new Error('no mail'); };
const moves = () => vi.spyOn(billing, 'postpone');
const charge = async () => [billing.subscriptions.get(plan)!.endsAt, (await run(sql`select current_period_ends_at as at from subscriptions`)).map(({ at }) => new Date(at as string).toISOString())[0]];
const days = () => mails.map(({ subject }) => /el (.+ 2031)/.exec(subject)![1]);
const said = async () => (await run(sql`select summary from audit_log where changes ? 'renewal_mail' order by created_at, id`)).map(({ summary }) => summary);

test('a week before, each Admin is told once how much, when and how to cancel', async () => {
  await renewsAt(renewal);
  const other = (await signIn(company, 'admin')).userId;
  await run(sql`insert into user_settings (user_id, name, notification_types, email_notifications) values (${other}, 'Persona ficticia', '[]', false)`);
  await run(sql`update team_members set status = 'revoked' where user_id = ${(await signIn(company, 'admin')).userId}`);
  for (const role of ['manager', 'accountant', 'resident'] as const) await signIn(company, role);
  await everyHour(before(8));
  expect(mails).toEqual([]);
  await everyHour(before(7));
  expect(mails.map(({ to }) => to).sort()).toEqual([admin, other].map((id) => `${id}@ejemplo.test`).sort());
  const [{ subject, text }] = mails as [Mail];
  expect(subject).toBe('Tu plan Constructora se renueva el 20 mar 2031 · Constructora ficticia');
  for (const part of ['plan Constructora', '$1,390.84, IVA incluido', '20 mar 2031', 'https://app.test/ajustes/plan', 'aunque apagues']) expect(text).toContain(part);
  for (const days of [7, 6, 5, 1]) await everyHour(before(days));
  expect(mails).toHaveLength(2);
  expect(reported()).toEqual([]);
  expect(await said()).toEqual(Array(2).fill('Se avisó por correo a un Admin del cobro del plan del 20 mar 2031.'));
});

test('two workers at once, or a task that runs again after sending, write once', async () => {
  await renewsAt(renewal);
  await work(before(8)); // what hiring asked for
  await Promise.all([1, 2, 3].map(() => announceRenewals(db, before(7))));
  const [first, ...more] = await tasks();
  const { data } = first!;
  expect(more).toEqual([]);
  await Promise.all([1, 2, 3].map(() => sendRenewalMail(data, db, async (mail) => { await new Promise((done) => setTimeout(done, 100)); await send(mail); }, before(7))));
  await sendRenewalMail(data, db, send, before(7));
  expect(mails).toHaveLength(1);
});

test('another total or another day is told again, and the same one is not', async () => {
  await renewsAt(renewal);
  await everyHour(before(7));
  await renewsAt(new Date(Date.parse(renewal) + 3_600_000).toISOString()); // the same day
  await everyHour(before(6));
  expect(mails).toHaveLength(1);
  billing.change(plan, { totalCents: 200000 });
  await renewsAt(renewal);
  await everyHour(before(6));
  await renewsAt(new Date(Date.parse(renewal) + DAY).toISOString());
  await everyHour(before(6));
  expect(mails.slice(1).map(({ text }) => [text.includes('$2,000.00'), text.includes('21 mar 2031')])).toEqual([[true, false], [true, true]]);
  await renewsAt(renewal); // back to a day that was told before the last one
  for (const days of [6, 5]) await everyHour(before(days));
  expect(mails.slice(3).map(({ subject }) => subject.includes('20 mar 2031'))).toEqual([true]);
});

test('nobody is told of a charge that will not come, also if only the provider knows it', async () => {
  await renewsAt(renewal);
  await announceRenewals(db, before(7));
  expect(await tasks()).toHaveLength(1);
  billing.change(plan, { cancelsAt: renewal }); // its notice was lost
  await work(before(7));
  await everyHour(before(6));
  expect(mails).toEqual([]);
  await billing.resume(plan);
  await renewsAt(renewal);
  await announceRenewals(db, before(6));
  await db.execute(sql`update organizations set closure_requested_at = now(), closure_requested_by = 'user' where id = ${company.id}`);
  await work(before(6));
  await everyHour(before(4));
  expect([mails, reported()]).toEqual([[], []]);
  await db.execute(sql`update organizations set closure_requested_at = null, closure_requested_by = null where id = ${company.id}`);
  await billing.cancel(plan, 'now');
  await notify(plan);
  await everyHour(before(6));
  expect(mails).toEqual([]);
});

test('what is saved may be old: the amount and the day are those of the provider', async () => {
  await renewsAt(renewal);
  await run(sql`update subscriptions set hired_total_cents = null`);
  await announceRenewals(db, before(7));
  billing.change(plan, { totalCents: 200000 });
  const isDown = { ...billing, read: async () => { throw new Error('down'); } };
  vi.mocked(billingProvider).mockReturnValue(isDown);
  const { data } = (await tasks())[0]!;
  await expect(sendRenewalMail(data, db, send, before(7))).rejects.toThrow('down');
  vi.mocked(billingProvider).mockReturnValue(billing);
  await work(before(7));
  expect(mails.map(({ text }) => text.includes('$2,000.00'))).toEqual([true]);
});

test('a day without mail still leaves five, and while it cannot leave the charge waits: one day more each day, once', async () => {
  const postpone = moves();
  await renewsAt(renewal);
  for (const day of [7, 6, 5]) await everyHour(before(day), fails);
  expect([reported(), await said(), postpone.mock.calls]).toEqual([[], [], []]);
  for (let hour = 0; hour < 3; hour += 1) await everyHour(before(4), fails);
  expect([postpone.mock.calls, reported(), await charge()]).toEqual([[[plan, '2031-03-20T06:00:00Z', plus(1)]], [late], [plus(1), plus(1)]]);
  for (const day of [3, 3, 2, 2]) await everyHour(before(day), fails);
  expect([postpone.mock.calls.length, await charge()]).toEqual([3, [plus(3), plus(3)]]);
  for (const day of [2, 1, 0, -1, -2]) await everyHour(before(day));
  expect([days(), postpone.mock.calls.length, await charge()]).toEqual([['23 mar 2031'], 3, [plus(3), plus(3)]]);
  expect((await said()).slice(0, 2).sort()).toEqual(['No se avisó por correo con cinco días de anticipación a un Admin del cobro del plan del 20 mar 2031.', 'Se pidió posponer el cobro del plan del 20 mar 2031 al 21 mar 2031 para avisar por correo con cinco días de anticipación.']);
  expect((await said()).at(-1)).toBe('Se avisó por correo a un Admin del cobro del plan del 23 mar 2031.');
  expect(await run(sql`select status, (select count(*)::int from subscription_payments) as payments from subscriptions`)).toEqual([{ status: 'active', payments: 1 }]);
});

test('one that was asked for in time and could not leave until the next day says the new date', async () => {
  await renewsAt(renewal);
  await announceRenewals(db, before(5));
  await work(before(4));
  await everyHour(before(3));
  expect([days(), reported(), await charge()]).toEqual([['21 mar 2031'], [late], [plus(1), plus(1)]]);
});

test('without a known total the email leaves without it and is reported, and the charge does not wait for ever', async () => {
  const postpone = moves();
  billing.change(plan, { totalCents: null });
  await renewsAt(renewal);
  for (const day of [7, 6, 4, 3]) await everyHour(before(day));
  expect([mails.length, mails[0]!.text.includes('Todavía no podemos confirmar el total.'), mails[0]!.text.includes('$')]).toEqual([1, true, false]);
  expect([reported(), postpone.mock.calls, await charge()]).toEqual([['The total of a renewal is not known'], [], [renewal, renewal]]);
});

test('an email that leaves after midnight did not give five days', async () => {
  await renewsAt(renewal);
  const clock = vi.spyOn(performance, 'now');
  await everyHour(before(5), async (mail) => { await send(mail); clock.mockReturnValue(performance.now() + 61_000); });
  clock.mockRestore();
  expect([days(), reported(), await charge()]).toEqual([['20 mar 2031'], [late], [renewal, renewal]]);
  for (const day of [4, 3]) await everyHour(before(day));
  expect([days(), await charge()]).toEqual([['20 mar 2031', '21 mar 2031'], [plus(1), plus(1)]]);
});

test('a charge that one Admin was told of in time is never moved, also if that Admin leaves', async () => {
  const postpone = moves();
  await renewsAt(renewal);
  await everyHour(before(5));
  const other = (await signIn(company, 'admin')).userId;
  await everyHour(before(4), fails);
  await everyHour(before(3));
  await run(sql`update team_members set status = 'revoked' where user_id = ${admin}`);
  await signIn(company, 'admin');
  for (const day of [2, 1]) await everyHour(before(day), fails);
  expect([mails.map(({ to }) => to), days(), postpone.mock.calls.length, await charge()]).toEqual([[admin, other].map((id) => `${id}@ejemplo.test`), ['20 mar 2031', '20 mar 2031'], 0, [renewal, renewal]]);
});

test('several at once move it once and write once', async () => {
  const postpone = moves();
  await renewsAt(renewal);
  const data = { organizationId: company.id, userId: admin };
  await Promise.all([announceRenewals(db, before(4)), announceRenewals(db, before(4)), sendRenewalMail(data, db, send, before(4)), sendRenewalMail(data, db, send, before(4))]);
  await everyHour(before(4));
  expect([postpone.mock.calls.length, days(), await charge()]).toEqual([1, ['21 mar 2031'], [plus(1), plus(1)]]);
});

test('if it was moved but not saved, nobody is told until it is known, and it is not moved again', async () => {
  await renewsAt(renewal);
  const postpone = moves();
  const read = vi.spyOn(billing, 'read');
  postpone.mockImplementationOnce(async (id, _from, to) => { billing.change(id, { endsAt: to }); read.mockRejectedValue(new Error('down')); throw new Error('no answer'); });
  await everyHour(before(4));
  expect([mails, await charge()]).toEqual([[], [plus(1), renewal]]);
  read.mockRestore();
  expect(await notify(plan)).toBe(200); // its notice comes before the next try
  await everyHour(before(4));
  expect([postpone.mock.calls.length, days(), await charge()]).toEqual([1, ['21 mar 2031'], [plus(1), plus(1)]]);
});

test('if the provider refuses, it is reported, told with the date that it has, and tried again', async () => {
  const postpone = moves().mockRejectedValue(new Error('refused'));
  await renewsAt(renewal);
  await everyHour(before(4));
  expect([days(), await charge()]).toEqual([['20 mar 2031'], [renewal, renewal]]);
  expect(reported()).toEqual(expect.arrayContaining([late, 'refused', 'A charge that was not announced in time was not moved']));
  postpone.mockImplementation(async () => {}); // it says yes and does nothing
  vi.mocked(reportError).mockClear();
  await everyHour(before(4));
  expect(reported()).toEqual(['A charge that was not announced in time was not moved']);
  postpone.mockRestore();
  for (const day of [3, 3]) await everyHour(before(day));
  expect([days(), await charge()]).toEqual([['20 mar 2031', '22 mar 2031'], [plus(2), plus(2)]]);
});

test('in the last moment it is not moved, because it could be charged twice', async () => {
  const postpone = moves();
  await renewsAt(renewal);
  await everyHour(new Date(Date.parse(renewal) - 60_000));
  expect([postpone.mock.calls.length, reported(), days()]).toEqual([0, [late], ['20 mar 2031']]);
});

test('a plan that is cancelled, over, owed or of a company that closes is not moved', async () => {
  const postpone = moves();
  for (const more of [{ cancelsAt: renewal }, { cancelsAt: null, state: 'unpaid', startsAt: inDays(-1), failedAt: inDays(-1) }] as const) {
    await renewsAt(renewal);
    billing.change(plan, more); // its notice was lost
    await everyHour(before(4));
  }
  billing.change(plan, { state: 'paid', failedAt: null });
  await renewsAt(renewal);
  await db.execute(sql`update organizations set closure_requested_at = now(), closure_requested_by = 'user' where id = ${company.id}`);
  await everyHour(before(4));
  await db.execute(sql`update organizations set closure_requested_at = null, closure_requested_by = null where id = ${company.id}`);
  billing.change(plan, { state: 'over', endedAt: new Date().toISOString() });
  await everyHour(before(4));
  expect([postpone.mock.calls, mails]).toEqual([[], []]);
});

test('a plan that is resumed with less than five days left is charged on its date, as before', async () => {
  const postpone = moves();
  const soon = inDays(3);
  await renewsAt(soon);
  await billing.cancel(plan, 'period_end');
  await notify(plan);
  await billing.resume(plan);
  await notify(plan);
  await everyHour(new Date(), fails);
  await everyHour(new Date());
  expect([postpone.mock.calls.length, billing.subscriptions.get(plan)!.endsAt, mails.length, reported()]).toEqual([0, soon, 1, [late]]);
});

const accept = (by: string, at: string, charge: string) => run(sql`insert into subscription_consents (id, organization_id, created_by, plan, subtotal_cents, tax_cents, total_cents, frequency, first_charge_at, accepted_text, ip_address, created_at)
  values (${randomUUID()}, ${company.id}, ${by}, 'builder', 119900, 19184, 139084, 'month', ${charge}, 'Autorizo', '127.0.0.1', ${at})`);
test('the first charge after a trial is announced to every Admin if hiring left five days', async () => {
  await renewsAt(renewal);
  await accept(admin, before(6).toISOString(), renewal);
  await everyHour(before(6));
  expect(mails).toHaveLength(1);
});

test('with less than five days left, the other Admins are told as soon as it is hired, and it is not late', async () => {
  const [charge, postpone] = [inDays(3), moves()];
  const other = (await signIn(company, 'admin')).userId;
  await accept(admin, new Date().toISOString(), charge);
  await run(sql`update subscriptions set provider_subscription_id = null`);
  await run(sql`delete from pgboss.job where data ->> 'organizationId' = ${company.id}`);
  billing.change(plan, { endsAt: charge });
  expect(await notify(plan)).toBe(200);
  await work(new Date(), fails);
  await everyHour(new Date());
  expect(mails.map(({ to }) => to)).toEqual([`${other}@ejemplo.test`]);
  expect([reported(), postpone.mock.calls.length]).toEqual([[], 0]);
  billing.change(plan, { totalCents: 200000 }); // not what was accepted
  await notify(plan);
  await everyHour(new Date());
  expect([mails.length, reported(), postpone.mock.calls.length, billing.subscriptions.get(plan)!.endsAt]).toEqual([3, [late], 1, new Date(Date.parse(second(charge)) + 2 * DAY).toISOString()]);
});

test('the day is the one of the company', async () => {
  await db.execute(sql`update organizations set timezone = 'America/Tijuana' where id = ${company.id}`);
  await renewsAt(renewal);
  await everyHour(before(7));
  expect(mails[0]!.text).toContain(formatDay(todayIn('America/Tijuana', new Date(renewal))));
  expect(mails[0]!.text).toContain('19 mar 2031');
});
