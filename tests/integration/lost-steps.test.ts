import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as readActivity } from '@/app/api/audit/route';
import { POST } from '@/app/api/auth/[action]/route';
import { POST as startSteps, PUT as confirmSteps } from '@/app/api/settings/security/two-steps/route';
import { DELETE as removeSteps } from '@/app/api/settings/team/members/[id]/two-steps/route';
import { GET as readTeam } from '@/app/api/settings/team/route';
import { applyOften, applyRemovals, cancelRemoval, listRemovals, requestRemoval } from '@/core/access/application/lost-two-steps';
import { sendTwoStepsMail } from '@/core/access/application/remove-two-steps';
import type { Role } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { addTask } from '@/db/tasks';
import { cancellingRemovals } from '@/db/two-steps';
import { auth } from '@/lib/server/auth';
import { sendMail } from '@/lib/server/mail';
import { createCompany, reason } from './fixtures';

vi.mock('@/lib/server/mail', () => ({ sendMail: vi.fn(async () => {}) }));
vi.mock('@/db/tasks', async (original) => { const all = await original<typeof import('@/db/tasks')>(); return { ...all, addTask: vi.fn(all.addTask) }; });
vi.mock('@/db/activity', async (original) => { const all = await original<typeof import('@/db/activity')>(); return { ...all, recordChange: vi.fn(all.recordChange) }; });
const seen = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock('next/headers', () => ({ headers: async () => seen.headers }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
const owner = createDatabase(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
const password = 'Obra segura 1';
type Jar = Map<string, string>;
type Company = Awaited<ReturnType<typeof createCompany>>;
type Person = { email: string; userId: string; jar: Jar };
let company: Company;
let [admin, luis]: Person[] = [];
let [adminId, memberId] = ['', ''];
let codes: string[] = [];

beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  for (const [name, value] of Object.entries({ DATABASE_URL: url, APP_URL: 'https://app.test', BETTER_AUTH_SECRET: 'x'.repeat(32) })) vi.stubEnv(name, value);
});
beforeEach(async () => {
  company = await createCompany(db);
  [admin, luis] = [await register(), await register()];
  [adminId, memberId] = [await join(company, admin, 'admin'), await join(company, luis, 'resident')];
  codes = await protect(luis);
  vi.mocked(sendMail).mockClear();
});
afterAll(() => Promise.all([db.$client.end(), owner.$client.end()]));

const headersOf = (jar: Jar) => new Headers({ origin: 'https://app.test', cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; '), 'x-forwarded-for': randomUUID() });
async function enter(action: string, body: object, jar: Jar = new Map()) {
  const answer = await POST(new Request(`https://app.test/api/auth/${action}`, { method: 'POST', headers: headersOf(jar), body: JSON.stringify(body) }), { params: Promise.resolve({ action }) });
  for (const cookie of answer.headers.getSetCookie()) jar.set(...(cookie.split(';')[0]!.split('=', 2) as [string, string]));
  return { status: answer.status, next: (await answer.json()).next };
}
async function ask(handler: (request: Request, context: never) => Promise<Response>, { jar }: Person, body?: object, id = '') {
  seen.headers = headersOf(jar);
  const answer = await handler(new Request('https://app.test/', { method: 'POST', headers: seen.headers, ...(body && { body: JSON.stringify(body) }) }), { params: Promise.resolve({ id }) } as never);
  return { status: answer.status, body: answer.status === 204 ? undefined : await answer.json() };
}
async function register(): Promise<Person> {
  const [email, jar] = [`${randomUUID()}@ejemplo.test`, new Map()];
  await enter('sign-up', { name: 'Persona de Prueba', email, phone: '771 555 0100', password, accept_terms: true }, jar);
  expect(await enter('verify', { email, code: vi.mocked(sendMail).mock.lastCall![0].text.match(/\b\d{6}\b/)![0] }, jar)).toMatchObject({ status: 200 });
  const { rows } = await db.execute<{ id: string }>(sql`select id from auth_users where email = ${email}`);
  return { email, userId: rows[0]!.id, jar };
}
async function join(where: Company, { userId, email }: Person, role: Role) {
  const id = randomUUID();
  await where.run((tx) => tx.execute(sql`insert into team_members (id, organization_id, created_by, user_id, email, role, status) values (${id}, ${where.id}, 'user', ${userId}, ${email}, ${role}, 'active')`));
  await db.execute(sql`update auth_sessions set active_organization_id = ${where.id} where user_id = ${userId}`);
  return id;
}
const hire = async (role: Role, where = company) => { const one = await register(); await join(where, one, role); return one; };
/** Turns the two steps on, and gives the recovery codes. */
async function protect(person: Person): Promise<string[]> {
  const { key, recovery_codes } = (await ask(startSteps, person, { password })).body;
  const secret = Buffer.from([...key].map((letter: string) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(letter).toString(2).padStart(5, '0')).join('').match(/.{8}/g)!.map((byte: string) => parseInt(byte, 2))).toString();
  expect((await ask(confirmSteps, person, { code: (await auth().api.generateTOTP({ body: { secret } })).code })).status).toBe(204);
  return recovery_codes;
}
const remove = (who = admin!, id = memberId, body: object = { password }) => ask(removeSteps, who, body, id);
const signIn = ({ email }: Person, jar?: Jar) => enter('sign-in', { email, password }, jar);
const isOn = async ({ userId }: Person) => (await db.execute<{ on: boolean }>(sql`select u.two_factor_enabled and t.verified is true as on from auth_users u left join auth_two_factors t on t.user_id = u.id where u.id = ${userId}`)).rows[0]!.on;
const rowsOf = async (query: ReturnType<typeof sql>, where = company) => (await where.run((tx) => tx.execute(query))).rows;
const history = () => rowsOf(sql`select created_by, summary from audit_log where action = 'team.manage'`);
const mailsTo = async ({ userId }: Person) => (await db.execute<{ name: string; limit: number; delay: number; max: number }>(sql`select name, retry_limit as limit, retry_delay as delay, retry_delay_max as max from pgboss.job where name like '%.mail' and data ->> 'userId' = ${userId}`)).rows;

test('an Admin removes the two steps of somebody who lost them: it is told, and the password alone enters', async () => {
  const written: string[] = [];
  const spies = [vi.spyOn(process.stdout, 'write'), vi.spyOn(process.stderr, 'write'), vi.spyOn(console, 'log'), vi.spyOn(console, 'error')];
  const waiting: Jar = new Map();
  expect((await signIn(luis!, waiting)).next).toBe('code');
  for (const spy of spies) spy.mockImplementation(((text: unknown) => { written.push(String(text)); return true; }) as never);
  const answer = await remove().finally(() => spies.forEach((spy) => spy.mockRestore()));
  expect(answer.status).toBe(204);
  expect((await db.execute(sql`select 1 from auth_two_factors where user_id = ${luis!.userId}`)).rows).toEqual([]);
  expect((await enter('second-step', { recovery_code: codes[0] }, waiting)).status).toBe(422); // the code of before opens nothing
  expect(await signIn(luis!)).toEqual({ status: 200, next: 'home' });
  expect((await ask(startSteps, luis!, { password })).status).toBe(200); // the session that was open goes on, and can turn them on again
  expect(await history()).toEqual([{ created_by: admin!.userId, summary: `Quitó la verificación en dos pasos de ${luis!.email}.` }]);
  for (const [role, seen] of [['manager', 1], ['resident', 0]] as const) expect((await ask(readActivity, await hire(role))).body.data.filter(({ action }: { action: string }) => action === 'team.manage')).toHaveLength(seen);
  expect(await rowsOf(sql`select user_id, type from notifications`)).toEqual([{ user_id: luis!.userId, type: 'account' }]);
  expect(written.join()).toContain('two-steps');
  for (const hidden of [luis!.email, admin!.email, password, ...codes]) expect(written.join()).not.toContain(hidden);
});

test('the email leaves whatever happens next, and is tried for more than a day', async () => {
  expect((await remove()).status).toBe(204);
  await rowsOf(sql`update notifications set read_at = now()`);
  await rowsOf(sql`update team_members set status = 'revoked' where id = ${memberId}`);
  const [mail, ...others] = await mailsTo(luis!);
  expect([mail?.name, others]).toEqual(['two-steps.mail', []]);
  expect(Array.from({ length: mail!.limit }, (_, time) => Math.min(mail!.max, mail!.delay * 2 ** time)).reduce((sum, wait) => sum + wait)).toBeGreaterThan(86_400);
  vi.mocked(sendMail).mockRejectedValueOnce(new Error('no answer'));
  await expect(sendTwoStepsMail(luis!)).rejects.toThrow('no answer'); // so the queue tries again
  await db.execute(sql`update auth_users set email = ${`nuevo-${luis!.email}`} where id = ${luis!.userId}`);
  await sendTwoStepsMail(luis!);
  expect(vi.mocked(sendMail).mock.lastCall).toEqual([{ to: `nuevo-${luis!.email}`, subject: 'Te quitaron la verificación en dos pasos', text: expect.stringContaining('entras solo con tu contraseña') }]);
  await sendTwoStepsMail({ userId: randomUUID() }); // an account that was erased
  expect(sendMail).toHaveBeenCalledTimes(2);
});

test('only another Admin of the company does it, with a plan', async () => {
  for (const role of ['manager', 'resident', 'accountant'] as const) expect((await remove(await hire(role))).status).toBe(403);
  const stranger = await hire('admin', await createCompany(db));
  expect([(await remove(stranger)).status, (await remove(admin, randomUUID())).status, (await remove(admin, 'x')).status]).toEqual([404, 404, 404]);
  await protect(admin!);
  expect((await remove(admin, adminId)).status).toBe(403);
  await rowsOf(sql`update team_members set status = 'revoked' where id = ${memberId}`);
  expect((await remove()).status).toBe(404);
  await rowsOf(sql`insert into subscriptions (id, organization_id, created_by, plan, status, trial_ends_at) values (${randomUUID()}, ${company.id}, 'system', 'trial', 'trialing', now() - interval '1 day')`);
  expect((await remove()).status).toBe(402); // the plan ended
  expect([await isOn(luis!), await isOn(admin!), await history(), await mailsTo(luis!)]).toEqual([true, true, [], []]);
});

test('it needs the password of the Admin, with a limit', async () => {
  expect((await remove(admin, memberId, {})).status).toBe(422);
  const guess = () => remove(admin, memberId, { password: 'No es 1' });
  expect(await guess()).toMatchObject({ status: 422, body: { error: { fields: { password: 'Esta no es tu contraseña.' } } } });
  for (let time = 0; time < 9; time += 1) expect((await guess()).status).toBe(422);
  expect((await remove()).status).toBe(429);
  expect([await isOn(luis!), await history()]).toEqual([true, []]);
});

test('once: without the two steps on there is nothing to remove', async () => {
  const other = await hire('admin');
  expect((await Promise.all([remove(), remove(other)])).map(({ status }) => status).sort()).toEqual([204, 409]);
  await ask(startSteps, luis!, { password }); // a key that was never confirmed
  expect(await remove()).toMatchObject({ status: 409, body: { error: { message: 'Esta persona no tiene activa la verificación en dos pasos.' } } });
  expect([await history(), await mailsTo(luis!)]).toMatchObject([{ length: 1 }, { length: 1 }]);
});

test('an account that also works in another company is for support, without saying which', async () => {
  const elsewhere = await createCompany(db);
  await elsewhere.run((tx) => tx.execute(sql`update organizations set name = 'Empresa reservada' where id = ${elsewhere.id}`));
  const place = await join(elsewhere, luis!, 'resident');
  const refused = await remove();
  expect(refused).toMatchObject({ status: 403, body: { error: { message: expect.stringContaining('soporte') } } });
  expect(JSON.stringify(refused.body)).not.toMatch(new RegExp(`reservada|${elsewhere.id}`));
  await rowsOf(sql`update team_members set status = 'revoked' where id = ${place}`, elsewhere);
  expect((await remove()).status).toBe(204); // and until here they were on
});

test('if the email cannot be asked for, nothing changes', async () => {
  vi.mocked(addTask).mockRejectedValueOnce(new Error('the queue is down'));
  expect((await remove()).status).toBe(500);
  expect([await isOn(luis!), await history(), await rowsOf(sql`select 1 from notifications`)]).toEqual([true, [], []]);
  expect((await remove()).status).toBe(204);
});

test('only an Admin learns who has them on', async () => {
  const team = async (who: Person) => (await ask(readTeam, who)).body.items as { id: string; has_two_steps?: boolean }[];
  expect((await team(admin!)).filter((one) => one.has_two_steps).map(({ id }) => id)).toEqual([memberId]);
  expect(JSON.stringify(await team(await hire('manager')))).not.toContain('two_steps');
});

/** Only the owner of the base can move the clock, without its rules. */
const ends = (moved = '72 hours') => owner.transaction(async (tx) => {
  await tx.execute(sql`alter table auth_two_step_removals disable trigger user`);
  await tx.execute(sql`update auth_two_step_removals set requested_at = now() - ${moved}::interval where user_id = ${luis!.userId}`);
  await tx.execute(sql`alter table auth_two_step_removals enable trigger user`);
});
const requestAndWait = () => requestRemoval(luis!.email).then(() => ends());
const removals = async () => (await db.execute(sql`select cancelled_at is not null as cancelled, applied_at is not null as applied, told_at is not null as told from auth_two_step_removals where user_id = ${luis!.userId} order by requested_at`)).rows;
const sent = () => vi.mocked(sendMail).mock.calls.map(([mail]) => mail).filter(({ to }) => to === luis!.email);
const waiting = { cancelled: false, applied: false, told: false };

test('support removes them 72 hours after asking, once, and writes at both moments', async () => {
  const before = Date.now();
  const asked = await requestRemoval(` ${luis!.email.toUpperCase()} `);
  expect(asked.is_new).toBe(true);
  expect(Math.abs(Date.parse(asked.due_at) - before - 72 * 3_600_000)).toBeLessThan(60_000);
  expect(sent()).toMatchObject([{ subject: 'Soporte va a quitar los dos pasos de tu cuenta', text: expect.stringMatching(/a las \d\d:\d\d[^]*código de recuperación[^]*soporte/) }]);
  expect([await requestRemoval(luis!.email), sent().length]).toEqual([{ is_new: false, due_at: asked.due_at }, 1]); // neither another email nor another wait
  expect((await listRemovals()).filter(({ email }) => email === luis!.email)).toEqual([{ email: luis!.email, due_at: asked.due_at }]);
  await ends('71 hours 59 minutes');
  vi.useFakeTimers({ now: Date.now() + 90 * 3_600_000, toFake: ['Date'] }); // the clock of the base decides
  await applyRemovals();
  vi.useRealTimers();
  expect([await isOn(luis!), await removals()]).toEqual([true, [waiting]]);
  await ends();
  await Promise.all([applyRemovals(), applyRemovals()]);
  await applyRemovals();
  expect([await isOn(luis!), await removals()]).toEqual([false, [{ cancelled: false, applied: true, told: true }]]);
  expect(sent().map(({ subject }) => subject)).toEqual(['Soporte va a quitar los dos pasos de tu cuenta', 'Soporte quitó los dos pasos de tu cuenta']);
  expect((await signIn(luis!)).next).toBe('home');
});

test('a request needs its email, and the last email is tried again', async () => {
  vi.mocked(sendMail).mockRejectedValueOnce(new Error('no answer'));
  await expect(requestRemoval(luis!.email)).rejects.toThrow('no answer');
  expect(await removals()).toEqual([]);
  await requestAndWait();
  vi.mocked(sendMail).mockRejectedValueOnce(new Error('no answer'));
  await applyRemovals();
  expect([await isOn(luis!), await removals()]).toEqual([false, [{ cancelled: false, applied: true, told: false }]]);
  await applyRemovals();
  expect([await removals(), sent().length]).toEqual([[{ cancelled: false, applied: true, told: true }], 4]); // two of them did not leave
});

test('entering with the second step cancels it, and only that', async () => {
  await requestAndWait();
  const jar: Jar = new Map();
  await signIn(luis!, jar);
  await db.execute(sql`update auth_verifications set expires_at = now() + interval '30 days' where value = ${luis!.userId}`); // other tests move their clock days ahead, and the library deletes what expired
  expect((await enter('second-step', { recovery_code: 'aaaaa-aaaaa' }, jar)).status).toBe(422);
  expect(await removals()).toEqual([waiting]); // neither the password alone nor a wrong code
  const verify = auth().api.verifyBackupCode;
  let job: Promise<void> | undefined;
  // The job arrives while the code is being checked: it waits, and finds the request cancelled.
  const spy = vi.spyOn(auth().api, 'verifyBackupCode').mockImplementationOnce((async (input: Parameters<typeof verify>[0]) => {
    job = applyRemovals();
    await Promise.race([job, new Promise((resolve) => setTimeout(resolve, 1000))]);
    return verify(input);
  }) as never);
  expect((await enter('second-step', { recovery_code: codes[0] }, jar)).status).toBe(200);
  await job?.finally(() => spy.mockRestore());
  expect([await isOn(luis!), await removals(), sent().length]).toEqual([true, [{ ...waiting, cancelled: true }], 1]);
});

test('many second steps at once do not use up the connections', async () => {
  const check = () => cancellingRemovals(db, luis!.userId, async () => (await db.execute(sql`select 1`)).rows.length);
  const together = async () => (await Promise.allSettled(Array.from({ length: 12 }, check))).map((one) => (one.status === 'fulfilled' ? one.value : one.reason.code));
  expect(await together()).toEqual(Array(12).fill(1));
  await requestRemoval(luis!.email);
  expect(new Set(await together())).toEqual(new Set([1, 'RATE_LIMITED'])); // one at a time, and the rest without waiting
});

test('support cancels it, and it never reaches the two steps turned on later', async () => {
  await requestRemoval(luis!.email);
  await cancelRemoval(luis!.email);
  await expect(cancelRemoval(luis!.email)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await ends();
  await applyRemovals();
  expect(await isOn(luis!)).toBe(true);
  await requestRemoval(luis!.email);
  expect((await remove()).status).toBe(204); // another Admin was faster
  await protect(luis!);
  await ends();
  await applyRemovals();
  expect([await isOn(luis!), (await listRemovals()).some(({ email }) => email === luis!.email)]).toEqual([true, false]);
});

test('the command tells the operator what happened, without secrets', async () => {
  const run = (action = '', written = '', ...more: string[]) => new Promise<{ code: number; text: string }>((resolve) => {
    const child = execFile(process.execPath, ['scripts/two-steps.mjs', action, ...more], { env: { ...process.env, SMTP_URL: 'smtp://127.0.0.1:1' } }, (error, out, problems) => resolve({ code: Number(error?.code ?? 0), text: out + problems }));
    child.stdin!.on('error', () => {}).end(`${written}\n`);
  });
  for (const wrong of [await run(), await run('request'), await run('request', '', luis!.email)]) expect(wrong).toEqual({ code: 1, text: expect.stringMatching(/^Uso:[^@]*$/) }); // the email is never in the arguments
  expect(await run('request', 'nadie@ejemplo.test')).toEqual({ code: 1, text: 'No hay ninguna cuenta con ese correo.\n' });
  expect(await run('request', admin!.email)).toEqual({ code: 1, text: 'Esa cuenta no tiene activa la verificación en dos pasos.\n' });
  expect([await run('request', luis!.email), await removals()]).toEqual([{ code: 1, text: expect.stringMatching(/^No se pudo terminar[^@]*$/) }, []]);
  await requestRemoval(luis!.email);
  const list = await run('list');
  expect(list).toEqual({ code: 0, text: expect.stringContaining(luis!.email) });
  for (const hidden of [(await db.execute<{ secret: string }>(sql`select secret from auth_two_factors where user_id = ${luis!.userId}`)).rows[0]!.secret, ...codes]) expect(list.text).not.toContain(hidden);
  expect(await run('cancel', luis!.email)).toEqual({ code: 0, text: expect.stringContaining('cancelada') });
  expect(await removals()).toEqual([{ ...waiting, cancelled: true }]);
});

const activity = (where = company) => rowsOf(sql`select created_by, summary from audit_log where action = 'team.manage'`, where);
const told = { created_by: 'system', summary: 'Soporte quitó los dos pasos de Luis Prueba.' };
const rename = (name: string, where = company) => rowsOf(sql`update team_members set name = ${name} where user_id = ${luis!.userId}`, where);

test('each company where the person works learns it once, and nothing of the others', async () => {
  const [other, former] = [await createCompany(db), await createCompany(db)];
  for (const place of [other, former]) await join(place, luis!, 'admin');
  await rowsOf(sql`update team_members set status = 'revoked' where user_id = ${luis!.userId}`, former);
  await rename('Luis Prueba');
  await rename('Luis de la otra', other);
  await requestAndWait();
  expect([await activity(), await activity(other)]).toEqual([[], []]); // asking writes nothing
  await Promise.all([applyRemovals(), applyRemovals()]);
  await applyRemovals();
  expect([await activity(), await activity(other), await activity(former)]).toEqual([[told], [{ ...told, summary: 'Soporte quitó los dos pasos de Luis de la otra.' }], []]);
  const whole = JSON.stringify(await rowsOf(sql`select * from audit_log where action = 'team.manage'`));
  for (const hidden of [other.id, former.id, 'Luis de la otra', luis!.email]) expect(whole).not.toContain(hidden);
});

test('a request that was cancelled writes nothing in the activity', async () => {
  await requestAndWait();
  await cancelRemoval(luis!.email);
  await applyRemovals();
  expect(await activity()).toEqual([]);
});

test('neither a company that is being erased nor one without a plan stops it', async () => {
  const leaving = await createCompany(db);
  await join(leaving, luis!, 'admin');
  await rename('Luis Prueba');
  await rowsOf(sql`update organizations set closure_requested_at = now(), closure_requested_by = 'x', erasure_started_at = now() where id = ${leaving.id}`, leaving);
  await rowsOf(sql`insert into subscriptions (id, organization_id, created_by, plan, status, trial_ends_at) values (${randomUUID()}, ${company.id}, 'system', 'trial', 'trialing', now() - interval '1 day')`);
  await requestAndWait();
  await applyRemovals();
  expect([await isOn(luis!), await activity(), await activity(leaving)]).toEqual([false, [told], []]);
});

test('if the activity cannot be written nothing is removed, and the next turn does both', async () => {
  await rename('Luis Prueba');
  await requestAndWait();
  vi.mocked(recordChange).mockRejectedValueOnce(new Error('no room'));
  await applyRemovals();
  expect([await isOn(luis!), await removals(), await activity()]).toEqual([true, [waiting], []]);
  await applyRemovals();
  expect([await isOn(luis!), await activity()]).toEqual([false, [told]]);
});

test('without a safe address for the links nothing is written nor sent', async () => {
  await requestAndWait();
  for (const wrong of ['', 'app.test', 'http://app.test', 'ftp://localhost']) {
    vi.stubEnv('APP_URL', wrong);
    await expect(requestRemoval(admin!.email), wrong).rejects.toThrow('APP_URL');
    await expect(applyRemovals(), wrong).rejects.toThrow('APP_URL');
  }
  vi.stubEnv('APP_URL', 'https://app.test');
  expect([await isOn(luis!), await removals(), sent().length]).toEqual([true, [waiting], 1]);
});

test('the app can neither move the clock nor open again what ended', async () => {
  await requestRemoval(luis!.email);
  const change = (set: ReturnType<typeof sql>, which = sql`true`) => reason(db.execute(sql`update auth_two_step_removals set ${set} where user_id = ${luis!.userId} and ${which}`));
  expect([await reason(db.execute(sql`insert into auth_two_step_removals (user_id, two_factor_id, requested_at) values (${luis!.userId}, 'another', now() - interval '72 hours')`)), await change(sql`requested_at = now() - interval '72 hours'`), await change(sql`applied_at = now() + interval '73 hours'`), await change(sql`two_factor_id = 'another'`)]).toEqual(Array(4).fill('IMMUTABLE_RECORD'));
  await cancelRemoval(luis!.email);
  expect(await change(sql`cancelled_at = null`)).toBe('IMMUTABLE_RECORD');
  await requestAndWait();
  await applyRemovals();
  for (const reset of [sql`applied_at = null`, sql`told_at = null`]) expect(await change(reset, sql`applied_at is not null`)).toBe('IMMUTABLE_RECORD');
});

test('the server looks for them every quarter of an hour', async () => {
  await requestAndWait();
  vi.useFakeTimers({ toFake: ['setInterval'] });
  applyOften();
  vi.advanceTimersByTime(900_000);
  vi.useRealTimers();
  await vi.waitFor(async () => expect(await isOn(luis!)).toBe(false), { timeout: 10_000 });
});
