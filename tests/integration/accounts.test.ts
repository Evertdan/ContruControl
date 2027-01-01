import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST } from '@/app/api/auth/[action]/route';
import { GET as readMe } from '@/app/api/me/route';
import { POST as addPhone } from '@/app/api/push-subscriptions/route';
import { GET as readNotices } from '@/app/api/settings/notifications/route';
import { POST as renewCodes } from '@/app/api/settings/security/two-steps/recovery-codes/route';
import { DELETE as stopSteps, GET as readSteps, POST as startSteps, PUT as confirmSteps } from '@/app/api/settings/security/two-steps/route';
import { DELETE as closeOne } from '@/app/api/settings/security/sessions/[id]/route';
import { GET as listOpen } from '@/app/api/settings/security/sessions/route';
import { POST as changePassword } from '@/app/api/settings/security/password/route';
import { sendPush } from '@/core/notifications/application/push';
import { exported, internal } from '@/db/account';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { notify } from '@/db/notifications';
import type { Tasks } from '@/db/tasks';
import { onRequestError } from '@/instrumentation';
import { auth } from '@/lib/server/auth';
import { sendMail } from '@/lib/server/mail';
import { currentIdentity } from '@/lib/server/session';
import { createCompany } from './fixtures';

vi.mock('@/lib/server/mail', () => ({ sendMail: vi.fn(async () => {}) }));
const seen = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock('next/headers', () => ({ headers: async () => seen.headers }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  for (const [name, value] of Object.entries({ DATABASE_URL: url, APP_URL: 'https://app.test', BETTER_AUTH_SECRET: 'x'.repeat(32) })) vi.stubEnv(name, value);
});
afterAll(() => db.$client.end());

const password = 'Obra segura 1';
let email = '';
let jar: Map<string, string>;
beforeEach(() => {
  email = `${randomUUID()}@ejemplo.test`;
  jar = new Map();
  vi.mocked(sendMail).mockClear();
  vi.useRealTimers();
});

/** A browser that keeps its cookies in `cookies`. */
async function call(action: string, body: object, { cookies = jar, origin = 'https://app.test', address = randomUUID() as string } = {}) {
  const headers = { origin, cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '), 'x-forwarded-for': address };
  const response = await POST(new Request(`https://app.test/api/auth/${action}`, { method: 'POST', headers, body: JSON.stringify(body) }), { params: Promise.resolve({ action }) });
  for (const cookie of response.headers.getSetCookie()) {
    const [, name, value] = cookie.match(/^([^=]+)=([^;]*)/)!;
    if (value && !/max-age=0/i.test(cookie)) cookies.set(name!, value);
    else cookies.delete(name!);
  }
  return { status: response.status, body: await response.json(), set: response.headers.getSetCookie() };
}
const form = (changes = {}) => ({ name: 'Persona de Prueba', email, phone: '771 555 0100', password, accept_terms: true, ...changes });
const mails = () => vi.mocked(sendMail).mock.calls.map(([mail]) => mail);
const lastCode = () => mails().at(-1)!.text.match(/\b\d{6}\b/)![0];
const who = (cookies = jar) => {
  seen.headers = new Headers({ cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; ') });
  return currentIdentity();
};
/** The limit of one code each minute, already over. */
const later = () => vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ['Date'] });
async function register() {
  expect(await call('sign-up', form())).toMatchObject({ status: 200, body: { next: 'verify' } });
  const answer = await call('verify', { email, code: lastCode() });
  expect(answer).toMatchObject({ status: 200, body: { next: 'home' } });
  return answer;
}

test('a person registers, verifies the email with a code and is inside for 7 days', async () => {
  const { set } = await register();
  const session = set.find((cookie) => cookie.includes('session_token'))!;
  expect(session).toMatch(/Max-Age=604800/);
  expect(session).toMatch(/HttpOnly/i);
  expect(session).toMatch(/Secure/i);
  const identity = await who();
  expect(identity).toEqual({ userId: expect.any(String), organizationId: null, sessionId: expect.any(String) });
  const { rows } = await db.execute(sql`select s.name, s.phone, u.terms_version, u.terms_accepted_at is not null as accepted from user_settings s join auth_users u on u.id = s.user_id where u.id = ${identity!.userId}`);
  expect(rows).toEqual([{ name: 'Persona de Prueba', phone: '7715550100', terms_version: '1-borrador', accepted: true }]);
  vi.useFakeTimers({ now: Date.now() + 7 * 86_400_000 + 1000, toFake: ['Date'] });
  expect(await who()).toBeNull();
});

test('no account without accepting the texts, or with a weak password', async () => {
  for (const [changes, field] of [[{ accept_terms: false }, 'accept_terms'], [{ password: 'sin mayuscula 1' }, 'password'], [{ password: 'Sin numero' }, 'password'], [{ password: 'Corta 1' }, 'password'], [{ phone: '123' }, 'phone']] as const) {
    expect(await call('sign-up', form(changes))).toMatchObject({ status: 422, body: { error: { code: 'VALIDATION_FAILED', fields: { [field]: expect.any(String) } } } });
  }
  expect((await db.execute(sql`select 1 from auth_users where email = ${email}`)).rows).toEqual([]);
});

test('the acceptance keeps the version, the moment, the address and the promotions, and nobody changes it', async () => {
  const before = Date.now();
  expect(await call('sign-up', form({ accept_promotions: true }), { address: '203.0.113.7' })).toMatchObject({ status: 200 });
  const kept = async () => (await db.execute<{ version: string; at: string; ip: string; hash: string; promotions: boolean }>(sql`select terms_version as version, terms_accepted_at as at, terms_ip as ip, terms_hash as hash, accepts_promotions as promotions from auth_users where email = ${email}`)).rows[0]!;
  const first = await kept();
  expect(first).toMatchObject({ version: '1-borrador', ip: '203.0.113.7', hash: expect.stringMatching(/^[\da-f]{64}$/), promotions: true });
  expect(Math.abs(new Date(first.at).getTime() - before)).toBeLessThan(60_000);
  for (const change of [sql`terms_version = '2'`, sql`terms_accepted_at = now() + interval '1 day'`, sql`terms_ip = null`, sql`terms_hash = null`, sql`id = 'another'`]) await expect(db.execute(sql`update auth_users set ${change} where email = ${email}`)).rejects.toMatchObject({ cause: { message: 'IMMUTABLE_RECORD' } });
  // Verifying the email writes in the same row, and who changes their mind about the promotions can.
  expect((await call('verify', { email, code: lastCode() })).status).toBe(200);
  await db.execute(sql`update auth_users set accepts_promotions = false where email = ${email}`);
  expect(await kept()).toEqual({ ...first, promotions: false });
});

test('a verified account is not deleted nor made unverified, so nobody replaces its acceptance', async () => {
  await call('sign-up', form());
  await db.execute(sql`delete from auth_users where email = ${email}`); // nobody proved yet that the email is theirs
  later();
  await register();
  for (const attack of [sql`delete from auth_users where email = ${email}`, sql`update auth_users set email_verified = false where email = ${email}`]) await expect(db.execute(attack)).rejects.toMatchObject({ cause: { message: 'IMMUTABLE_RECORD' } });
  expect((await call('sign-in', { email, password })).status).toBe(200);
});

test('who registers the same email while its owner verifies it does not take its place', async () => {
  await call('sign-up', form());
  const code = lastCode();
  later();
  const { api } = auth();
  const verify = api.verifyEmailOTP;
  let other: ReturnType<typeof call> | undefined;
  const spy = vi.spyOn(api, 'verifyEmailOTP').mockImplementationOnce((async (input: Parameters<typeof verify>[0]) => {
    other = call('sign-up', form({ password: 'Clave ajena 9' }), { cookies: new Map() });
    await new Promise((done) => setTimeout(done, 1000)); // it would have replaced the registration by now
    return verify(input);
  }) as typeof verify);
  expect((await call('verify', { email, code })).status).toBe(200);
  spy.mockRestore();
  expect(await other).toMatchObject({ status: 200, body: { next: 'verify' } }); // the same answer as always
  expect((await call('sign-in', { email, password: 'Clave ajena 9' }, { cookies: new Map() })).status).toBe(401);
  expect((await call('sign-in', { email, password }, { cookies: new Map() })).status).toBe(200);
});

test('the promotions are off for who does not ask for them', async () => {
  await register();
  expect((await db.execute(sql`select accepts_promotions as promotions from auth_users where email = ${email}`)).rows).toEqual([{ promotions: false }]);
});

test('in production there are no new accounts until the texts are published, and who has one enters', async () => {
  await register();
  const known = email;
  email = `${randomUUID()}@ejemplo.test`;
  vi.stubEnv('NODE_ENV', 'production');
  const data = { LEGAL_NAME: 'Empresa Ficticia', LEGAL_RFC: 'EFI200101AB1', LEGAL_ADDRESS: 'Calle Falsa 1', LEGAL_EMAIL: 'legal@ejemplo.test', LEGAL_PHONE: '5500000000', LEGAL_CITY: 'Pachuca', LEGAL_CONTACT: 'Atención', LEGAL_INVOICING: 'Timbrado', LEGAL_DATE: '2026-01-01' };
  try {
    expect(await call('sign-up', form())).toMatchObject({ status: 403, body: { error: { code: 'FORBIDDEN', message: expect.stringContaining('Todavía no abrimos el registro') } } });
    expect((await db.execute(sql`select 1 from auth_users where email = ${email}`)).rows).toEqual([]);
    expect((await call('sign-in', { email: known, password })).status).toBe(200);
    for (const [name, value] of Object.entries(data)) vi.stubEnv(name, value);
    expect((await call('sign-up', form())).status).toBe(200);
    expect((await db.execute(sql`select terms_version as version from auth_users where email = ${email}`)).rows).toEqual([{ version: '1' }]);
  } finally {
    vi.stubEnv('NODE_ENV', 'test');
    for (const name of Object.keys(data)) vi.stubEnv(name, undefined);
  }
});

test('without the code nobody enters, and five wrong ones end it', async () => {
  await call('sign-up', form());
  const code = lastCode();
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i += 1) expect(await call('verify', { email, code: wrong })).toMatchObject({ status: 422, body: { error: { fields: { code: expect.any(String) } } } });
  expect((await call('verify', { email, code })).status).toBe(422);
  expect(await who()).toBeNull();
});

test('nobody verifies an account with a password that somebody else chose', async () => {
  const attacker = new Map<string, string>();
  await call('sign-up', form({ password: 'Clave ajena 9' }), { cookies: attacker });
  // The owner of the email receives that code, but did not start that registration.
  expect((await call('verify', { email, code: lastCode() })).status).toBe(422);
  later();
  await call('sign-up', form());
  expect((await call('verify', { email, code: lastCode() }, { cookies: attacker })).status).toBe(422);
  expect((await call('verify', { email, code: lastCode() })).status).toBe(200);
  expect(await call('sign-in', { email, password: 'Clave ajena 9' }, { cookies: attacker })).toMatchObject({ status: 401, body: { error: { code: 'INVALID_CREDENTIALS' } } });
});

test('registering an email that has an account answers the same, changes nothing and tells its owner', async () => {
  await register();
  later();
  const other = new Map<string, string>();
  expect(await call('sign-up', form({ password: 'Clave ajena 9' }), { cookies: other })).toMatchObject({ status: 200, body: { next: 'verify' } });
  expect(mails().at(-1)).toMatchObject({ to: email, subject: 'Ya tienes una cuenta en ContruControl' });
  expect((await call('sign-in', { email, password: 'Clave ajena 9' }, { cookies: other })).status).toBe(401);
  expect((await call('sign-in', { email, password }, { cookies: other })).status).toBe(200);
});

test('entering and recovering do not tell who has an account, not even after registering it', async () => {
  await call('sign-up', form());
  const unverified = await call('sign-in', { email, password }, { cookies: new Map() });
  const unknown = await call('sign-in', { email: `${randomUUID()}@ejemplo.test`, password }, { cookies: new Map() });
  expect(unverified).toMatchObject({ status: 401, body: { error: { code: 'INVALID_CREDENTIALS' } } });
  expect([unverified.body.error.message, unverified.set]).toEqual([unknown.body.error.message, unknown.set]);
  later();
  expect(await call('recover', { email })).toMatchObject({ status: 200, body: { next: 'reset' } });
  expect(mails()).toHaveLength(1); // only the one of the registration
});

test('who left before verifying registers again', async () => {
  await call('sign-up', form());
  jar = new Map();
  for (const action of ['verify', 'resend']) expect(await call(action, { email, ...(action === 'verify' && { code: lastCode() }) })).toMatchObject({ status: 422, body: { error: { message: 'Tu registro venció. Crea tu cuenta de nuevo.' } } });
  later();
  await register();
  expect(await who()).not.toBeNull();
});

test('entering completes a profile that was not saved', async () => {
  await register();
  await db.execute(sql`delete from user_settings where user_id = ${(await who())!.userId}`);
  await call('sign-in', { email, password });
  expect((await db.execute(sql`select name from user_settings where user_id = ${(await who())!.userId}`)).rows).toEqual([{ name: 'Persona de Prueba' }]);
});

test('another code waits one minute, and the previous one stops working', async () => {
  await call('sign-up', form());
  const first = lastCode();
  expect((await call('resend', { email })).status).toBe(429);
  later();
  expect((await call('resend', { email })).status).toBe(200);
  expect(mails()).toHaveLength(2);
  if (first !== lastCode()) expect((await call('verify', { email, code: first })).status).toBe(422);
  expect((await call('verify', { email, code: lastCode() })).status).toBe(200);
});

test('the recovery uses a code and closes every open session', async () => {
  await register();
  later();
  expect(await call('recover', { email }, { cookies: new Map() })).toMatchObject({ status: 200, body: { next: 'reset' } });
  const code = lastCode();
  expect((await call('reset', { email, code, password: 'debil' })).status).toBe(422);
  expect(await call('reset', { email, code, password: 'Obra nueva 2' })).toMatchObject({ status: 200, body: { next: 'sign-in' } });
  expect(await who()).toBeNull();
  expect((await call('reset', { email, code, password: 'Obra nueva 3' })).status).toBe(422);
  expect((await call('sign-in', { email, password })).status).toBe(401);
  expect((await call('sign-in', { email, password: 'Obra nueva 2' })).status).toBe(200);
});

test('the recovery of an unknown email answers the same and writes to nobody', async () => {
  expect(await call('recover', { email })).toMatchObject({ status: 200, body: { next: 'reset' } });
  expect(mails()).toEqual([]);
});

test('signing out ends the session in the base, not only in the browser', async () => {
  await register();
  const before = new Map(jar);
  expect((await call('sign-out', {})).status).toBe(200);
  expect(await who(before)).toBeNull();
});

test('the error of a screen says which person and company had it, and leaves the session as it was', async () => {
  await register();
  const company = await createCompany(db);
  const { userId, sessionId } = (await who())!;
  await db.execute(sql`update auth_sessions set active_organization_id = ${company.id}, expires_at = now() + interval '1 day' where id = ${sessionId}`);
  const kept = async () => (await db.execute(sql`select * from auth_sessions where user_id = ${userId}`)).rows;
  const before = await kept();
  const cookie = seen.headers.get('cookie')!;
  const lines: string[] = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((line) => lines.push(String(line)) > 0);
  vi.stubEnv('NEXT_RUNTIME', 'nodejs');
  const fail = () => onRequestError(new Error(`${email} debe $98,765.00`), { path: '/obras/1?name=Juan', method: 'GET', headers: { cookie } }, { routerKind: 'App Router', routePath: '/obras/[id]', routeType: 'render', revalidateReason: undefined });
  try {
    await fail();
    await vi.waitFor(() => expect(lines).toHaveLength(1), 5000);
    expect(JSON.parse(lines[0]!)).toEqual({ time: expect.any(String), level: 'error', event: 'error', version: expect.any(String), request_id: expect.any(String), route: '/obras/[id]', user_id: userId, organization_id: company.id, error_type: 'Error', at: expect.any(String) });
    expect(await kept()).toEqual(before);
    // One that ended names nobody, and asking does not delete it.
    await db.execute(sql`update auth_sessions set expires_at = now() - interval '1 day' where id = ${sessionId}`);
    const ended = await kept();
    await fail();
    await vi.waitFor(() => expect(lines).toHaveLength(2), 5000);
    expect(JSON.parse(lines[1]!)).not.toHaveProperty('user_id');
    expect(await kept()).toEqual(ended);
    // The base stops: every error is reported once, its own failure is not, and a burst does not pile up on it.
    lines.length = 0;
    const connect = vi.spyOn(pg.Pool.prototype, 'connect').mockImplementation(() => new Promise((_, reject) => setTimeout(() => reject(new Error('ECONNREFUSED')), 200)) as never);
    await Promise.all(Array.from({ length: 10 }, fail));
    await vi.waitFor(() => expect(lines).toHaveLength(10), 5000);
    await new Promise((done) => setTimeout(done, 500));
    expect(connect).toHaveBeenCalledTimes(3);
    expect(lines.map((line) => JSON.parse(line).at)).toEqual(Array(10).fill(expect.stringContaining('accounts.test.ts')));
  } finally {
    vi.restoreAllMocks();
    vi.stubEnv('NEXT_RUNTIME', undefined);
  }
});

test('guessing a password stops after ten attempts from the same place', async () => {
  const headers = { origin: 'https://app.test', 'x-forwarded-for': '203.0.113.7' };
  const guess = async () => (await POST(new Request('https://app.test/', { method: 'POST', headers, body: JSON.stringify({ email, password: 'Otra clave 1' }) }), { params: Promise.resolve({ action: 'sign-in' }) })).status;
  const answers = [];
  for (let i = 0; i < 11; i += 1) answers.push(await guess());
  expect(answers).toEqual([...Array(10).fill(401), 429]);
});

test('one place cannot try with every account', async () => {
  const headers = { origin: 'https://app.test', 'x-forwarded-for': '203.0.113.8' };
  const attempts = Array.from({ length: 101 }, (_, n) => POST(new Request('https://app.test/', { method: 'POST', headers, body: JSON.stringify({ email: `${n}-${email}`, code: '123456', password }) }), { params: Promise.resolve({ action: 'reset' }) }));
  expect((await Promise.all(attempts)).filter(({ status }) => status === 429)).toHaveLength(1);
});

test('another site cannot use the access, and an unknown action does not exist', async () => {
  for (const origin of ['https://otro.test', 'null', '']) expect((await call('sign-in', { email, password }, { origin })).status).toBe(403);
  for (const action of ['get-session', 'constructor']) expect((await call(action, {})).status).toBe(404);
});

/** What a browser asks about its own account. */
async function ask(handler: (request: Request, context: never) => Promise<Response>, { cookies = jar, body, id = '' }: { cookies?: Map<string, string>; body?: object; id?: string } = {}) {
  await who(cookies);
  const answer = await handler(new Request('https://app.test/', { method: 'POST', headers: seen.headers, ...(body && { body: JSON.stringify(body) }) }), { params: Promise.resolve({ id }) } as never);
  return { status: answer.status, body: answer.status === 204 ? undefined : await answer.json() };
}

test('a session that is closed from another device is refused in its next request', async () => {
  await register();
  const phone = new Map<string, string>();
  await call('sign-in', { email, password }, { cookies: phone });
  const { items } = (await ask(listOpen)).body;
  expect(items.map(({ is_this }: { is_this: boolean }) => is_this)).toEqual([false, true]);
  expect(JSON.stringify(items)).not.toContain('token');
  const mine = items[1].id;
  // Nobody closes the one in use here, nor the one of another person.
  expect((await ask(closeOne, { id: mine })).status).toBe(422);
  const mailbox = email;
  email = `${randomUUID()}@ejemplo.test`;
  const stranger = jar = new Map();
  await register();
  await ask(closeOne, { cookies: stranger, id: items[0].id });
  expect(await who(phone)).not.toBeNull();
  await call('sign-in', { email: mailbox, password }, { cookies: jar = new Map() });
  expect([(await ask(closeOne, { id: items[0].id })).status, (await ask(closeOne, { id: items[0].id })).status]).toEqual([204, 204]);
  expect(await who(phone)).toBeNull();
  expect((await ask(listOpen, { cookies: phone })).status).toBe(401);
});

test('changing the password needs the current one, and closes every other session', async () => {
  await register();
  const phone = new Map<string, string>();
  await call('sign-in', { email, password }, { cookies: phone });
  const next = 'Otra segura 2';
  expect(await ask(changePassword, { body: { current_password: 'No es 1', password: next } })).toMatchObject({ status: 422, body: { error: { fields: { current_password: expect.any(String) } } } });
  expect(await ask(changePassword, { body: { current_password: password, password } })).toMatchObject({ status: 422, body: { error: { fields: { password: expect.any(String) } } } });
  expect(await ask(changePassword, { body: { current_password: password, password: 'debil' } })).toMatchObject({ status: 422, body: { error: { fields: { password: expect.any(String) } } } });
  expect(await who(phone)).not.toBeNull();
  const before = await who();
  expect((await ask(changePassword, { body: { current_password: password, password: next } })).status).toBe(204);
  expect(await who()).toEqual(before);
  expect(await who(phone)).toBeNull();
  expect((await call('sign-in', { email, password }, { cookies: phone })).status).toBe(401);
  expect((await call('sign-in', { email, password: next }, { cookies: phone })).status).toBe(200);
});

test('who finds an open session cannot guess the password without end', async () => {
  await register();
  const guess = async () => (await ask(changePassword, { body: { current_password: `Intento ${randomUUID()}`, password: 'Otra segura 2' } })).status;
  const answers = [];
  for (let time = 0; time < 11; time += 1) answers.push(await guess());
  expect(answers).toEqual([...Array(10).fill(422), 429]);
});

const decode = (key: string) => String.fromCharCode(...[...key].map((letter) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(letter).toString(2).padStart(5, '0')).join('').match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
/** What the application of the phone shows for that key now, made by the library and not by us. */
const shown = async (key: string) => (await auth().api.generateTOTP({ body: { secret: decode(key) } })).code;
const nextCode = (seconds = 30) => vi.useFakeTimers({ now: Date.now() + seconds * 1000, toFake: ['Date'] });
const other = (code: string) => (code === '000000' ? '111111' : '000000');
/** A person with the two steps on, who already saw another code in the phone. */
async function protect() {
  await register();
  const { key, recovery_codes } = (await ask(startSteps, { body: { password } })).body as { key: string; recovery_codes: string[] };
  expect((await ask(confirmSteps, { body: { code: await shown(key) } })).status).toBe(204);
  nextCode();
  return { key, recovery_codes };
}
const isOn = async () => (await ask(readSteps)).body;
const enter = async (cookies: Map<string, string>, secret = password) => (await call('sign-in', { email, password: secret }, { cookies })).body.next;

test('the two steps count after the first code, and they close no session', async () => {
  await register();
  const [phone, before] = [new Map<string, string>(), await who()];
  expect(await enter(phone)).toBe('home');
  expect(await ask(startSteps, { body: { password: 'No es 1' } })).toMatchObject({ status: 422, body: { error: { fields: { password: expect.any(String) } } } });
  const { body: { key, uri, recovery_codes } } = await ask(startSteps, { body: { password } });
  expect(uri).toMatch(/^otpauth:\/\/totp\/ContruControl/);
  expect(new Set(recovery_codes).size).toBe(10);
  const code = await shown(key);
  expect(await ask(confirmSteps, { body: { code: other(code) } })).toMatchObject({ status: 422, body: { error: { fields: { code: expect.any(String) } } } });
  expect([await isOn(), await enter(new Map())]).toEqual([{ is_on: false, recovery_codes: 0 }, 'home']);
  expect((await ask(confirmSteps, { body: { code } })).status).toBe(204);
  expect(await isOn()).toEqual({ is_on: true, recovery_codes: 10 });
  expect([await who(), (await who(phone))?.userId]).toEqual([before, before!.userId]);
  expect((await ask(startSteps, { body: { password } })).status).toBe(409);
});

test('the password alone opens nothing, and a code works once', async () => {
  const { key } = await protect();
  const [laptop, thief] = [new Map<string, string>(), new Map<string, string>()];
  const { body, set } = await call('sign-in', { email, password }, { cookies: laptop });
  expect(body).toEqual({ next: 'code' });
  for (const cookie of set) expect(await who(new Map([cookie.split(';')[0]!.split('=', 2) as [string, string]]))).toBeNull();
  expect((await db.execute(sql`select 1 from auth_sessions s join auth_users u on u.id = s.user_id where u.email = ${email}`)).rows).toHaveLength(1);
  const code = await shown(key);
  expect((await call('second-step', { code }, { cookies: new Map() })).status).toBe(422); // without the password
  expect(await call('second-step', { code: other(code) }, { cookies: laptop })).toMatchObject({ status: 422, body: { error: { fields: { code: expect.any(String) } } } });
  await enter(thief);
  const answers = await Promise.all([laptop, thief].map((cookies) => call('second-step', { code }, { cookies })));
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 422]);
  const [inside, outside] = answers[0]!.status === 200 ? [laptop, thief] : [thief, laptop];
  expect([(await who(inside)) === null, await who(outside)]).toEqual([false, null]);
  nextCode(); // the one before is still valid for a slow clock, but it was used
  const disguised = new Map([...outside].map(([name, value]) => [name, value.replace('-', '%2D')])); // the same cookie, written in another way
  for (const cookies of [disguised, outside]) expect(await call('second-step', { code }, { cookies })).toMatchObject({ status: 422, body: { error: { fields: { code: expect.stringContaining('ya se usó') } } } });
  expect((await call('second-step', { code: await shown(key) }, { cookies: outside })).status).toBe(200);
});

test('five wrong codes ask for the password again, and ten lock the second step for everybody', async () => {
  const { key, recovery_codes } = await protect();
  for (let round = 0; round < 2; round += 1) {
    const cookies = new Map<string, string>();
    await enter(cookies);
    for (let time = 0; time < 5; time += 1) expect((await call('second-step', time % 2 ? { recovery_code: 'aaaaa-aaaaa' } : { code: other(await shown(key)) }, { cookies })).status).toBe(422);
    expect((await call('second-step', { recovery_code: recovery_codes[0] }, { cookies })).status).toBe(round ? 429 : 422);
    expect(await who(cookies)).toBeNull();
  }
  const cookies = new Map<string, string>();
  await enter(cookies);
  expect((await call('second-step', { code: await shown(key) }, { cookies })).status).toBe(429);
  nextCode(15 * 60 + 30);
  await enter(cookies);
  expect((await call('second-step', { code: await shown(key) }, { cookies })).status).toBe(200);
});

test('a recovery code opens once, and new ones replace the others', async () => {
  const { recovery_codes: [first, second] } = await protect();
  const use = async (recovery_code: string) => {
    const cookies = new Map<string, string>();
    await enter(cookies);
    return (await call('second-step', { recovery_code }, { cookies })).status;
  };
  expect([await use(` ${first!.toUpperCase().replace('-', ' ')}`), await use(first!)]).toEqual([200, 422]);
  expect(await isOn()).toEqual({ is_on: true, recovery_codes: 9 });
  expect((await ask(renewCodes, { body: { password: 'No es 1' } })).status).toBe(422);
  const { recovery_codes } = (await ask(renewCodes, { body: { password } })).body;
  expect([recovery_codes.length, await use(second!), await use(recovery_codes[0])]).toEqual([10, 422, 200]);
});

test('turning them off needs the password, and only touches that person', async () => {
  await protect();
  expect(await ask(stopSteps, { body: { password: 'No es 1' } })).toMatchObject({ status: 422, body: { error: { fields: { password: expect.any(String) } } } });
  expect(await enter(new Map())).toBe('code');
  const before = await who();
  expect((await ask(stopSteps, { body: { password } })).status).toBe(204);
  expect([await who(), await isOn(), await enter(new Map())]).toEqual([before, { is_on: false, recovery_codes: 0 }, 'home']);
  expect((await ask(renewCodes, { body: { password } })).status).toBe(409);
  for (const handler of [readSteps, startSteps, confirmSteps, stopSteps, renewCodes]) expect((await ask(handler, { cookies: new Map(), ...(handler !== readSteps && { body: { password, code: '123456' } }) })).status).toBe(401);
});

test('a code of the email does not skip the second step', async () => {
  const { key } = await protect();
  later();
  await call('recover', { email });
  const code = lastCode();
  jar.set('cc_pending', (await who())!.userId);
  expect((await call('verify', { email, code })).status).toBe(422);
  expect((await call('reset', { email, code, password: 'Obra nueva 2' })).status).toBe(200);
  expect(await who()).toBeNull();
  expect([await enter(jar, 'Obra nueva 2'), await who()]).toEqual(['code', null]);
  expect((await call('second-step', { code: await shown(key) })).status).toBe(200);
  expect(await who()).not.toBeNull();
});

test('neither the key nor the recovery codes can be read in the base, in the logs, in the account or in what a company takes', async () => {
  const written: string[] = [];
  const spies = [vi.spyOn(process.stdout, 'write'), vi.spyOn(process.stderr, 'write'), vi.spyOn(console, 'log'), vi.spyOn(console, 'error')];
  for (const spy of spies) spy.mockImplementation(((text: unknown) => { written.push(String(text)); return true; }) as never);
  const { key, recovery_codes } = await protect();
  await enter(new Map());
  const me = JSON.stringify((await ask(readMe)).body);
  for (const spy of spies) spy.mockRestore();
  expect(written.join()).toContain('two-steps');
  const { rows } = await db.execute<{ kept: string }>(sql`select concat((select json_agg(t) from auth_two_factors t), (select json_agg(u) from auth_users u), (select json_agg(v) from auth_verifications v), (select json_agg(a) from audit_log a)) as kept`);
  for (const text of [rows[0]!.kept, me, written.join()]) for (const hidden of [key, decode(key), password, ...recovery_codes]) expect(text).not.toContain(hidden);
  expect(me).not.toMatch(/two_|factor|recovery/);
  expect([...Object.keys(exported), ...internal].filter((table) => table.startsWith('auth_'))).toEqual([]);
});

/** A company where this person works, and what each of their browsers receives of a new notice. */
async function atWork() {
  await register();
  const [company, { userId }] = [await createCompany(db), (await who())!];
  await company.run((tx) => tx.execute(sql`insert into team_members (id, organization_id, created_by, user_id, email, role, status) values (${randomUUID()}, ${company.id}, 'user', ${userId}, ${email}, 'admin', 'active')`));
  const inside = async (cookies: Map<string, string>) => void (await db.execute(sql`update auth_sessions set active_organization_id = ${company.id} where id = ${(await who(cookies))!.sessionId}`));
  const entered = async (cookies = new Map<string, string>()) => { expect((await call('sign-in', { email, password }, { cookies })).status).toBe(200); await inside(cookies); return cookies; };
  /** Turns the notices on in this browser, which keeps the cookies of the answer. */
  const subscribe = async (cookies: Map<string, string>, name: string) => {
    await who(cookies);
    const body = { endpoint: `https://fcm.googleapis.com/fcm/send/${name}-${userId}`, keys: { p256dh: Buffer.alloc(65, 1).toString('base64url'), auth: Buffer.alloc(16, 1).toString('base64url') } };
    const answer = await addPhone(new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) }));
    expect(answer.status).toBe(201);
    for (const cookie of answer.headers.getSetCookie()) { expect(cookie).toMatch(/Path=\/api\/auth;.*HttpOnly; SameSite=Strict; Secure/); cookies.set(...(cookie.split(';')[0]!.split('=', 2) as [string, string])); }
  };
  const tell = async () => {
    const title = randomUUID();
    await company.run((tx) => notify(tx, { organizationId: company.id, userId, type: 'approvals', severity: 'info', title, body: '', entityType: 'expense', entityId: company.project, period: title }));
    const { rows } = await db.execute<{ data: Tasks['notification.push'] }>(sql`select data from pgboss.job where name = 'notification.push' and data ->> 'userId' = ${userId} order by created_on`);
    return rows.map(({ data }) => data);
  };
  const heard = async (tasks: Tasks['notification.push'][]) => {
    const names = new Set<string>();
    for (const task of tasks) await sendPush(task, db, async ({ endpoint }) => { names.add(endpoint.split('/').at(-1)!.split('-')[0]!); return 'sent'; });
    return [...names].sort();
  };
  return { entered, inside, subscribe, tell, ring: async () => heard(await tell()), heard, rings: async (cookies: Map<string, string>) => { await who(cookies); return (await (await readNotices(new Request('https://app.test/'))).json()).push; } };
}

test('closing a session silences that phone and no other, also for what was already on its way', async () => {
  const { entered, inside, subscribe, ring, tell, heard, rings } = await atWork();
  await inside(jar);
  const [phone, tablet] = [await entered(), await entered()];
  for (const [cookies, name] of [[jar, 'office'], [phone, 'phone'], [tablet, 'tablet']] as const) await subscribe(cookies, name);
  expect(await ring()).toEqual(['office', 'phone', 'tablet']);
  const waiting = await tell();
  const { sessionId } = (await who(phone))!;
  expect((await ask(closeOne, { id: sessionId! })).status).toBe(204);
  expect([await heard(waiting), await ring()]).toEqual([['office', 'tablet'], ['office', 'tablet']]);
  // Entering again does not turn it on by itself, and its settings say so.
  await entered(phone);
  expect([await ring(), await rings(phone), await rings(tablet)]).toEqual([['office', 'tablet'], false, true]);
  await call('sign-out', {}, { cookies: tablet });
  expect(await ring()).toEqual(['office']);
});

test('a new password silences the other phones, and recovering it silences all', async () => {
  const { entered, inside, subscribe, ring } = await atWork();
  await inside(jar);
  const phone = await entered();
  await subscribe(jar, 'office');
  await subscribe(phone, 'phone');
  expect((await ask(changePassword, { body: { current_password: password, password: 'Otra segura 2' } })).status).toBe(204);
  expect(await ring()).toEqual(['office']);
  // Also one that had already ended.
  await db.execute(sql`update auth_sessions set expires_at = now() - interval '1 minute' where id = ${(await who())!.sessionId}`);
  expect((await call('recover', { email })).status).toBe(200);
  expect((await call('reset', { email, code: lastCode(), password })).status).toBe(200);
  expect(await ring()).toEqual([]);
});

test('a session that ends by itself does not silence the phone, which goes on with the next one', async () => {
  const { entered, subscribe, ring, rings } = await atWork();
  const phone = await entered();
  await subscribe(phone, 'phone');
  const before = (await who(phone))!.sessionId;
  await db.execute(sql`update auth_sessions set expires_at = now() - interval '1 minute' where id = ${before}`);
  // Its cookie may still arrive: the clocks of a phone and of the server are not the same.
  expect([await who(phone), await ring()]).toEqual([null, ['phone']]);
  for (const name of [...phone.keys()].filter((one) => one.includes('session'))) phone.delete(name); // the browser forgets it at the same time
  await entered(phone);
  expect([await ring(), await rings(phone)]).toEqual([['phone'], true]);
  // From now on it is of the new session: closing the others leaves it, and closing this one silences it.
  await db.execute(sql`delete from auth_sessions where id = ${before}`);
  expect(await ring()).toEqual(['phone']);
  const { sessionId } = (await who(phone))!;
  await ask(closeOne, { id: sessionId! });
  expect(await ring()).toEqual([]);
});

test('the phone also goes on with the second step', async () => {
  const { entered, subscribe, ring, inside } = await atWork();
  const phone = await entered();
  await subscribe(phone, 'phone');
  const { body: { key } } = await ask(startSteps, { body: { password } });
  expect((await ask(confirmSteps, { body: { code: await shown(key) } })).status).toBe(204);
  nextCode();
  const before = (await who(phone))!.sessionId;
  expect(await enter(phone)).toBe('code');
  expect((await call('second-step', { code: await shown(key) }, { cookies: phone })).status).toBe(200);
  await inside(phone);
  await db.execute(sql`delete from auth_sessions where id = ${before}`);
  expect(await ring()).toEqual(['phone']);
});

test('who enters in the phone of somebody else silences that phone, and only once they are inside', async () => {
  const { entered, subscribe, ring } = await atWork();
  const [phone, tablet, ana] = [await entered(), await entered(), email];
  await subscribe(tablet, 'tablet');
  /** Ana turns the notices on in the phone and leaves it with her session open. */
  const left = async () => { email = ana; await entered(phone); await subscribe(phone, 'phone'); expect(await ring()).toEqual(['phone', 'tablet']); };
  const silent = async ({ body }: { body: object }) => { expect([body, phone.has('cc_device'), await ring()]).toEqual([{ next: 'home', rings: false }, false, ['tablet']]); };

  await left();
  const beto = email = `${randomUUID()}@ejemplo.test`;
  jar = phone;
  await call('sign-up', form());
  expect(await ring()).toEqual(['phone', 'tablet']);
  await silent(await call('verify', { email, code: lastCode() }));

  await left();
  email = beto;
  expect((await call('sign-in', { email, password: 'No es 1' })).status).toBe(401);
  expect(await ring()).toEqual(['phone', 'tablet']);
  await silent(await call('sign-in', { email, password }));

  const { body: { key } } = await ask(startSteps, { body: { password } });
  await ask(confirmSteps, { body: { code: await shown(key) } });
  nextCode();
  await left();
  email = beto;
  expect(await enter(phone)).toBe('code');
  expect(await ring()).toEqual(['phone', 'tablet']);
  await silent(await call('second-step', { code: await shown(key) }));
  // Who comes back to their own phone goes on.
  email = ana;
  expect((await call('sign-in', { email, password }, { cookies: tablet })).body).toEqual({ next: 'home', rings: true });
});
