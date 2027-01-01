import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as readActivity } from '@/app/api/audit/route';
import { POST } from '@/app/api/auth/[action]/route';
import { POST as startSteps, PUT as confirmSteps } from '@/app/api/settings/security/two-steps/route';
import { DELETE as removeSteps } from '@/app/api/settings/team/members/[id]/two-steps/route';
import { GET as readTeam } from '@/app/api/settings/team/route';
import { sendTwoStepsMail } from '@/core/access/application/remove-two-steps';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { addTask } from '@/db/tasks';
import { auth } from '@/lib/server/auth';
import { sendMail } from '@/lib/server/mail';
import { createCompany } from './fixtures';

vi.mock('@/lib/server/mail', () => ({ sendMail: vi.fn(async () => {}) }));
vi.mock('@/db/tasks', async (original) => { const all = await original<typeof import('@/db/tasks')>(); return { ...all, addTask: vi.fn(all.addTask) }; });
const seen = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock('next/headers', () => ({ headers: async () => seen.headers }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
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
afterAll(() => db.$client.end());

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
