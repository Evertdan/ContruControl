import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { DELETE as KEEP, POST as CANCEL } from '@/app/api/settings/subscription/cancel/route';
import { GET as PREVIEW, POST as CHANGE } from '@/app/api/settings/subscription/change/route';
import { GET as PLAN } from '@/app/api/settings/subscription/route';
import { announceRenewals, sendRenewalMail } from '@/core/billing/application/announce-renewals';
import { applyMigrations } from '@/db/apply-migrations';
import { lockRenewal } from '@/db/billing';
import { createDatabase } from '@/db/client';
import { billingProvider } from '@/lib/server/billing';
import type { FakeBilling } from '@/lib/server/billing/fake';
import { reportError } from '@/lib/server/monitor';
import { currentIdentity } from '@/lib/server/session';
import { hire, inDays, keeping, notify, second, startBilling } from './billing';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
vi.mock('@/lib/server/monitor', () => ({ reportError: vi.fn() }));
vi.mock('@/db/organizations', async (original) => ({ ...(await original<object>()), organizationIds: async () => [company.id] }));
vi.mock('@/lib/server/billing', () => ({ billingProvider: vi.fn() }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let billing: FakeBilling;
let id: string;
let admin: string;
beforeAll(async () => { await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!); vi.stubEnv('DATABASE_URL', url); });
beforeEach(async () => { billing = startBilling(); await newCompany(); });
afterAll(() => db.$client.end());

/** With Constructora, paid, and half of its month to go. */
async function newCompany() {
  company = await createCompany(db);
  const identity = await signIn(company, 'admin');
  admin = identity.userId;
  vi.mocked(currentIdentity).mockResolvedValue(identity);
  id = await hire(db, billing, company);
  await now({ startsAt: inDays(-15), endsAt: inDays(15) });
}
/** What happens at the provider, and its notice. */
async function now(more: Parameters<FakeBilling['change']>[1]) { billing.change(id, more); expect(await notify(id)).toBe(200); }
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const read = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const post = (body: object) => new Request('https://app.test/', { method: 'POST', headers: { 'x-forwarded-for': '203.0.113.7' }, body: JSON.stringify(body) });
const plan = async () => (await PLAN(new Request('https://app.test/'))).json();
const preview = async (to = 'company') => read(await PREVIEW(new Request(`https://app.test/?plan=${to}`)));
/** Asks with what the screen shows. */
async function asking(more: object = {}, to = 'company') {
  const { body } = await preview(to);
  return { id: randomUUID(), plan: to, due_cents: body.due?.total_cents ?? 0, total_cents: body.total_cents ?? 0, next_charge_at: body.next_charge_at ?? inDays(1), accepts_charges: true, ...more };
}
const send = async (body: object) => read(await CHANGE(post(body)));
const change = async (more: object = {}, to?: string) => send(await asking(more, to));
const charged = async () => (await run(sql`select total_cents::int as total from subscription_payments order by paid_at`)).map(({ total }) => total);
const consents = () => run(sql`select * from subscription_consents order by created_at`);
const refused = (message: string) => ({ status: 409, body: { error: { code: 'INVALID_TRANSITION', message: expect.stringContaining(message) } } });

test('an upgrade charges the days that are left, as it was read, and the next month its whole price', async () => {
  const { body } = await preview();
  const next = second(billing.subscriptions.get(id)!.endsAt);
  expect(body).toMatchObject({ plan: 'company', due: { subtotal_cents: 90000, tax_cents: 14400, total_cents: 104400 }, days_left: 15, total_cents: 347884, next_charge_at: next });
  for (const part of ['hoy se cobren a mi tarjeta $1,044.00, IVA incluido', '15 días', '$3,478.84']) expect(body.consent_text).toContain(part);
  expect([await charged(), await consents()]).toEqual([[139084], []]);
  expect(await change()).toMatchObject({ status: 200, body: { plan: 'company', status: 'active', limits: { projects: null }, hired_price: { total_cents: 347884 }, next_charge_at: next } });
  expect(await charged()).toEqual([139084, 104400]);
  const [consent, ...more] = await consents();
  expect(consent).toMatchObject({ created_by: admin, plan: 'company', total_cents: '347884', accepted_text: body.consent_text, ip_address: '203.0.113.7' });
  expect(more).toEqual([]);
  expect(await run(sql`select summary from audit_log where created_by = ${admin}`)).toMatchObject([{ summary: 'El plan Empresa quedó activo.' }]);
});

test('nothing is charged if the amount, the price or the date are not those that were read', async () => {
  const asked = await asking();
  for (const [more, field] of [[{ due_cents: 1 }, 'due_cents'], [{ total_cents: 1 }, 'total_cents'], [{ next_charge_at: inDays(16) }, 'next_charge_at'], [{ next_charge_at: inDays(14) }, 'next_charge_at'], [{ accepts_charges: false }, 'accepts_charges'], [{ plan: 'trial' }, 'plan']] as const) {
    expect(await send({ ...asked, ...more })).toMatchObject({ status: 422, body: { error: { fields: { [field]: expect.any(String) } } } });
  }
  await now({ endsAt: inDays(13) }); // two days later it costs less
  expect((await send(asked)).status).toBe(422);
  expect([await charged(), await consents(), (await plan()).plan]).toEqual([[139084], [], 'builder']);
});

test('a card that does not pay leaves the plan as it was and nothing owed', async () => {
  billing.fails.card = true;
  expect(await change()).toMatchObject(refused('No se cobró nada'));
  expect(await plan()).toMatchObject({ plan: 'builder', status: 'active', hired_price: { total_cents: 139084 } });
  expect(await charged()).toEqual([139084]);
  billing.fails.card = false;
  expect((await change()).status).toBe(200);
});

test('before the first charge it costs nothing today, and after a charge was postponed it does', async () => {
  await billing.cancel(id, 'now');
  await notify(id);
  const customerId = billing.subscriptions.get(id)!.customerId;
  id = billing.pay((await billing.startCheckout({ id: randomUUID(), customerId, organizationId: company.id, plan: 'independent', name: 'Plan', totalCents: 46284, firstChargeAt: inDays(10) })).id);
  await notify(id);
  expect((await preview()).body).toMatchObject({ due: { total_cents: 0 }, total_cents: 347884, consent_text: expect.stringContaining('Hoy no se cobra nada') });
  expect(await change()).toMatchObject({ status: 200, body: { plan: 'company' } });
  expect(await charged()).toEqual([139084]);
  await newCompany();
  await billing.postpone(id, inDays(1), inDays(5));
  await notify(id);
  expect((await preview()).body.due).toEqual({ subtotal_cents: 30000, tax_cents: 4800, total_cents: 34800 }); // five of thirty days
  expect((await change()).status).toBe(200);
  expect(await charged()).toEqual([139084, 34800]);
});

test('without a plan that is paid and going on, it says why not', async () => {
  const both = async (message: string, to?: string) => { expect(await preview(to)).toMatchObject(refused(message)); expect(await change({}, to)).toMatchObject(refused(message)); };
  await both('Ya tienes ese plan', 'builder');
  await now({ endsAt: inDays(0.001) });
  await both('renovando');
  await now({ endsAt: inDays(15), plan: null, totalCents: null });
  await both('cuánto cobra');
  await now({ plan: 'builder', totalCents: 139084, state: 'unpaid', failedAt: inDays(-1) });
  await both('cobro pendiente');
  await now({ failedAt: null, state: 'paid' });
  await db.execute(sql`update organizations set closure_requested_at = now(), closure_requested_by = 'user' where id = ${company.id}`);
  await both('cancela el cierre');
  await db.execute(sql`update organizations set closure_requested_at = null, closure_requested_by = null where id = ${company.id}`);
  await CANCEL(post({ ends: 'period_end' }));
  await both('quita la cancelación');
  await now({ state: 'over', endedAt: inDays(-1) });
  await both('No tienes un plan');
  vi.mocked(billingProvider).mockReturnValue(undefined);
  await both('Todavía no se puede pagar');
  expect([await charged(), await consents()]).toEqual([[139084], []]);
});

test('the same request charges once, also after a crash, and two Admins at once do not pay twice', async () => {
  const asked = await asking();
  billing.fails.afterPaying = true;
  expect((await send(asked)).status).toBe(500);
  billing.fails.afterPaying = false;
  for (let time = 0; time < 2; time += 1) expect(await send(asked)).toMatchObject({ status: 200, body: { plan: 'company' } });
  expect(await send({ ...asked, plan: 'builder' })).toMatchObject({ status: 409, body: { error: { code: 'IDEMPOTENCY_CONFLICT' } } });
  expect([await charged(), (await consents()).length]).toEqual([[139084, 104400], 1]);
  await newCompany();
  expect((await send({ ...(await asking()), id: asked.id })).status).toBe(409); // of another company
  const answers = await Promise.all([await asking(), await asking()].map(send));
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect([await charged(), (await consents()).length]).toEqual([[139084, 104400], 1]);
});

test('a request that stopped before charging does not charge later what is no longer so', async () => {
  const asked = await asking();
  vi.mocked(billingProvider).mockReturnValue({ ...billing, upgrade: async () => { throw new Error('down'); } });
  expect((await send(asked)).status).toBe(500);
  vi.mocked(billingProvider).mockReturnValue(billing);
  await now({ endsAt: inDays(13) });
  expect(await send(asked)).toMatchObject({ status: 409, body: { error: { code: 'IDEMPOTENCY_CONFLICT' } } });
  await now({ endsAt: inDays(15) });
  expect((await change()).status).toBe(200);
  expect(await send(asked)).toMatchObject({ status: 409 });
  expect(await charged()).toEqual([139084, 104400]);
});

test('close to the charge, who upgrades already read it: it is not moved, and the other Admins are told', async () => {
  await now({ plan: 'independent', totalCents: 46284, endsAt: inDays(3) });
  const other = (await signIn(company, 'admin')).userId;
  const postpone = vi.spyOn(billing, 'postpone');
  expect((await change({}, 'builder')).status).toBe(200);
  // One that was not charged does not hide what they had read.
  billing.fails.card = true;
  expect((await change()).status).toBe(409);
  await run(sql`delete from pgboss.job where name = 'renewal.mail' and data ->> 'organizationId' = ${company.id}`);
  await announceRenewals(db);
  expect(postpone).not.toHaveBeenCalled();
  expect(await run(sql`select data ->> 'userId' as id from pgboss.job where name = 'renewal.mail' and data ->> 'organizationId' = ${company.id} and state = 'created'`)).toEqual([{ id: other }]);
});

const lower = async () => { const answer = await change({}, 'independent'); expect(answer.status).toBe(200); return answer.body; };

test('a smaller plan starts with the next charge, and until then nothing changes nor is charged', async () => {
  const { body } = await preview('independent');
  const next = second(billing.subscriptions.get(id)!.endsAt);
  expect(body).toMatchObject({ plan: 'independent', starts_at: next, due: { total_cents: 0 }, total_cents: 46284, next_charge_at: next });
  for (const part of ['Mi plan Constructora sigue hasta el', 'sin devolución', '$462.84, IVA incluido, por el plan Independiente']) expect(body.consent_text).toContain(part);
  expect(await lower()).toMatchObject({ plan: 'builder', limits: { projects: 15 }, next_plan: 'independent', hired_price: { total_cents: 46284 }, next_charge_at: next });
  expect(await consents()).toMatchObject([{ plan: 'independent', total_cents: '46284', accepted_text: body.consent_text }]);
  expect(await preview('independent')).toMatchObject(refused('ya cambia a Independiente'));
  expect(await run(sql`select summary from audit_log where created_by = ${admin}`)).toMatchObject([{ summary: 'El plan cambiará a Independiente en el siguiente cobro.' }]);
  billing.renew(id);
  await notify(id);
  expect(await plan()).toMatchObject({ plan: 'independent', status: 'active', limits: { projects: 4 }, next_plan: null, hired_price: { total_cents: 46284 } });
  expect(await charged()).toEqual([139084, 46284]);
});

test('before that day it can be taken back, at the price that was hired', async () => {
  await now({ totalCents: 116000 });
  const asked = await asking({}, 'independent');
  for (let time = 0; time < 2; time += 1) expect(await send(asked)).toMatchObject({ status: 200, body: { next_plan: 'independent' } });
  const { body } = await preview('builder');
  expect(body).toMatchObject({ starts_at: null, due: { total_cents: 0 }, total_cents: 116000, consent_text: expect.stringContaining('Mi plan sigue siendo Constructora') });
  expect(await change({}, 'builder')).toMatchObject({ status: 200, body: { plan: 'builder', next_plan: null, hired_price: { total_cents: 116000 } } });
  expect(await preview('builder')).toMatchObject(refused('Ya tienes ese plan'));
  expect(await send(asked)).toMatchObject({ status: 409 }); // it does not lower it again
  billing.renew(id);
  await notify(id);
  expect([(await plan()).plan, await charged()]).toEqual(['builder', [139084, 116000]]);
});

test('an upgrade replaces it and pays the difference with the plan that was paid, and cancelling wins over it', async () => {
  await lower();
  expect((await preview()).body.due.total_cents).toBe(104400);
  expect(await change()).toMatchObject({ status: 200, body: { plan: 'company', next_plan: null, hired_price: { total_cents: 347884 } } });
  await newCompany();
  await lower();
  expect(await read(await CANCEL(post({ ends: 'period_end' })))).toMatchObject({ status: 200, body: { plan: 'builder', status: 'cancelled', next_plan: null, next_charge_at: null } });
  expect(await preview('builder')).toMatchObject(refused('quita la cancelación'));
  await now({ state: 'over', endedAt: inDays(-1) });
  expect([await plan(), await charged()]).toMatchObject([{ plan: 'builder', status: 'cancelled' }, [139084]]);
});

test('the email says the new total and the change, also if the charge was moved', async () => {
  const other = (await signIn(company, 'admin')).userId;
  await lower();
  await now({ endsAt: inDays(6) });
  const mails: { subject: string; text: string }[] = [];
  await sendRenewalMail({ organizationId: company.id, userId: other }, db, async (mail) => void mails.push(mail));
  expect(mails).toMatchObject([{ subject: expect.stringMatching(/^Tu plan cambia a Independiente el /), text: expect.stringContaining('$462.84, IVA incluido, por el plan Independiente') }]);
  expect(mails[0]!.text).toContain('Ese día tu plan cambia de Constructora a Independiente.');
  await billing.postpone(id, inDays(6), inDays(8));
  await notify(id);
  expect(await plan()).toMatchObject({ plan: 'builder', next_plan: 'independent' });
});

const cancel = async () => expect((await CANCEL(post({ ends: 'period_end' }))).status).toBe(200);
const keep = async (body: object) => read(await KEEP(post(body)));
const isKept = () => billing.subscriptions.get(id)!.cancelsAt === null;

test('a cancelled plan is kept only on the day and for the total that were read, and who accepted them is saved', async () => {
  await now({ totalCents: 116000 });
  expect((await plan()).keep).toBeNull();
  await cancel();
  const next = second(billing.subscriptions.get(id)!.endsAt);
  const shown = await plan();
  expect(shown.keep).toMatchObject({ plan: 'builder', subtotal_cents: 100000, tax_cents: 16000, total_cents: 116000, next_charge_at: next, consent_text: expect.stringContaining('Mi plan sigue siendo Constructora. Autorizo que se cobren cada mes a mi tarjeta $1,160.00, IVA incluido') });
  for (const [more, field] of [[{ total_cents: 139084 }, 'total_cents'], [{ next_charge_at: inDays(14) }, 'next_charge_at'], [{ next_charge_at: inDays(16) }, 'next_charge_at'], [{ accepts_charges: false }, 'accepts_charges']] as const)
    expect(await keep(keeping(shown, more))).toMatchObject({ status: 422, body: { error: { fields: { [field]: expect.any(String) } } } });
  expect([isKept(), await consents()]).toEqual([false, []]);
  expect(await keep(keeping(shown))).toMatchObject({ status: 200, body: { status: 'active', plan: 'builder', keep: null, next_charge_at: next, hired_price: { total_cents: 116000 } } });
  expect([isKept(), await charged()]).toEqual([true, [139084]]);
  expect(await consents()).toMatchObject([{ created_by: admin, plan: 'builder', total_cents: '116000', accepted_text: shown.keep.consent_text, ip_address: '203.0.113.7' }]);
});

test('the same request keeps it once: after a failure it goes on, and it does not take back a later cancelling', async () => {
  await cancel();
  const asked = keeping(await plan());
  vi.mocked(billingProvider).mockReturnValue({ ...billing, resume: async () => { throw new Error('down'); } });
  expect((await keep(asked)).status).toBe(500);
  vi.mocked(billingProvider).mockReturnValue(billing);
  for (let time = 0; time < 2; time += 1) expect(await keep(asked)).toMatchObject({ status: 200, body: { status: 'active' } });
  expect(await consents()).toHaveLength(1);
  await cancel();
  expect(await keep(asked)).toMatchObject({ status: 409, body: { error: { code: 'IDEMPOTENCY_CONFLICT' } } });
  expect(isKept()).toBe(false);
  const shown = await plan();
  const answers = await Promise.all([keeping(shown), keeping(shown)].map(keep));
  expect(answers.map(({ status }) => status)).toContain(200);
  expect([isKept(), (await plan()).status]).toEqual([true, 'active']);
});

test('kept with less than five days left, it is charged on its day, it is not late and the other Admins are told', async () => {
  await now({ endsAt: inDays(3) });
  const other = (await signIn(company, 'admin')).userId;
  await cancel();
  const [charge, postpone] = [billing.subscriptions.get(id)!.endsAt, vi.spyOn(billing, 'postpone')];
  await run(sql`delete from pgboss.job where name = 'renewal.mail' and data ->> 'organizationId' = ${company.id}`);
  expect((await keep(keeping(await plan()))).status).toBe(200);
  await announceRenewals(db);
  expect([postpone.mock.calls, billing.subscriptions.get(id)!.endsAt]).toEqual([[], charge]);
  expect(await run(sql`select changes from audit_log where changes ? 'renewal_mail'`)).toEqual([]);
  const mails: { to: string }[] = [];
  for (const userId of [admin, other]) await sendRenewalMail({ organizationId: company.id, userId }, db, async (mail) => void mails.push(mail));
  expect(mails).toMatchObject([{ to: `${other}@ejemplo.test` }]);
});

test('a smaller plan that was waiting when it was cancelled is what is kept, and it says so', async () => {
  await lower();
  await cancel();
  const shown = await plan();
  expect(shown).toMatchObject({ next_plan: null, keep: { plan: 'independent', total_cents: 46284, consent_text: expect.stringMatching(/^Mi plan Constructora sigue hasta el .+ cambia al plan Independiente/) } });
  expect(await keep(keeping(shown))).toMatchObject({ status: 200, body: { plan: 'builder', next_plan: 'independent', hired_price: { total_cents: 46284 } } });
});

test('a smaller plan that already started does not go back to the bigger one when a later charge is moved', async () => {
  await now({ plan: 'company', totalCents: 347884 });
  await lower();
  billing.renew(id);
  const { endsAt } = billing.subscriptions.get(id)!;
  await billing.postpone(id, endsAt, new Date(Date.parse(endsAt) + 86_400_000).toISOString());
  await notify(id);
  expect(await plan()).toMatchObject({ plan: 'independent', limits: { projects: 4 }, next_plan: null, hired_price: { total_cents: 46284 } });
  expect((await preview('builder')).body.due.total_cents).toBeGreaterThan(0);
});

/** Something else happens just before or after the provider answers this for the first time. */
function meanwhile(name: 'payments' | 'upgrade', when: 'before' | 'after', happens: () => Promise<unknown>) {
  let isFirst = true;
  const real = billing[name] as (...asked: unknown[]) => Promise<unknown>;
  vi.mocked(billingProvider).mockReturnValue({ ...billing, [name]: async (...asked: unknown[]) => {
    const isNow = isFirst;
    isFirst = false;
    if (isNow && when === 'before') await happens();
    const answer = await real(...asked);
    if (isNow && when === 'after') await happens();
    return answer;
  } });
}
const close = () => db.execute(sql`update organizations set closure_requested_at = now(), closure_requested_by = 'user' where id = ${company.id}`);

test('a notice that is late to give a bigger plan does not take back a smaller one that was asked for later', async () => {
  meanwhile('payments', 'before', async () => { await change(); await change({}, 'independent'); });
  expect(await notify(id)).toBe(200);
  expect(await plan()).toMatchObject({ plan: 'company', next_plan: 'independent', hired_price: { total_cents: 46284 } });
});

test('a notice of a paid difference that finds the plan busy comes again, and gives the bigger plan once', async () => {
  const asked = await asking();
  billing.fails.afterPaying = true;
  expect((await send(asked)).status).toBe(500);
  billing.fails.afterPaying = false;
  const [same, finish] = [{ id: `evt_${randomUUID().replaceAll('-', '')}` }, vi.spyOn(billing, 'finishUpgrade')];
  await db.transaction(async (lock) => {
    await lockRenewal(lock, company.id, 'charge');
    expect(await notify(id, same)).toBe(409);
    expect([await charged(), (await plan()).plan]).toEqual([[139084, 104400], 'builder']); // what was paid is already known
  });
  for (let time = 0; time < 2; time += 1) expect(await notify(id, same)).toBe(200);
  expect([await charged(), (await plan()).plan, finish.mock.calls.length]).toEqual([[139084, 104400], 'company', 1]);
});

test('nothing is charged to who is cancelling or closing, and if it was already charged it still ends and is reported', async () => {
  const asked = await asking();
  let looks = 0; // the second time is for the amount, once the plan was read as active
  vi.mocked(billingProvider).mockReturnValue({ ...billing, payments: async (one) => { looks += 1; if (looks === 2) await billing.cancel(id, 'period_end'); return billing.payments(one); } });
  expect(await send(asked)).toMatchObject({ status: 409 });
  expect(await charged()).toEqual([139084]);
  await newCompany();
  const again = await asking();
  vi.mocked(billingProvider).mockReturnValue({ ...billing, upgrade: async () => { throw new Error('down'); } });
  expect((await send(again)).status).toBe(500);
  meanwhile('payments', 'after', close);
  expect(await send(again)).toMatchObject(refused('Pediste cerrar la cuenta'));
  expect(await charged()).toEqual([139084]);
  await newCompany();
  const last = await asking();
  meanwhile('upgrade', 'after', close);
  vi.mocked(reportError).mockClear();
  expect(await send(last)).toMatchObject({ status: 200, body: { plan: 'company', status: 'cancelled', next_charge_at: null } });
  expect([isKept(), vi.mocked(reportError).mock.calls.length]).toEqual([false, 1]);
});

test('nobody cancels while the plan changes, and a request that cannot go on lets them start again', async () => {
  const asked = await asking();
  const answers: number[] = [];
  meanwhile('upgrade', 'before', async () => answers.push((await CANCEL(post({ ends: 'period_end' }))).status));
  expect((await send(asked)).status).toBe(200);
  expect([answers, isKept()]).toEqual([[409], true]);
  await newCompany();
  vi.mocked(billingProvider).mockReturnValue({ ...billing, upgrade: async () => null });
  expect(await change()).toMatchObject({ status: 409, body: { error: { code: 'IDEMPOTENCY_CONFLICT' } } });
  vi.mocked(billingProvider).mockReturnValue(billing);
  expect((await change()).status).toBe(200);
});

test('an app that was open since before is asked to be updated', async () => {
  await cancel();
  expect(await read(await KEEP(new Request('https://app.test/', { method: 'DELETE' })))).toMatchObject({ status: 426, body: { error: { code: 'APP_OUTDATED' } } });
  expect(isKept()).toBe(false);
});
