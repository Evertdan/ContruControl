import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST } from '@/app/api/auth/[action]/route';
import { DELETE as closeOne } from '@/app/api/settings/security/sessions/[id]/route';
import { GET as listOpen } from '@/app/api/settings/security/sessions/route';
import { POST as changePassword } from '@/app/api/settings/security/password/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { sendMail } from '@/lib/server/mail';
import { currentIdentity } from '@/lib/server/session';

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
async function call(action: string, body: object, { cookies = jar, origin = 'https://app.test' } = {}) {
  const headers = { origin, cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '), 'x-forwarded-for': randomUUID() };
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
  expect(rows).toEqual([{ name: 'Persona de Prueba', phone: '7715550100', terms_version: '2026-12', accepted: true }]);
  vi.useFakeTimers({ now: Date.now() + 7 * 86_400_000 + 1000, toFake: ['Date'] });
  expect(await who()).toBeNull();
});

test('no account without accepting the texts, or with a weak password', async () => {
  for (const [changes, field] of [[{ accept_terms: false }, 'accept_terms'], [{ password: 'sin mayuscula 1' }, 'password'], [{ password: 'Sin numero' }, 'password'], [{ password: 'Corta 1' }, 'password'], [{ phone: '123' }, 'phone']] as const) {
    expect(await call('sign-up', form(changes))).toMatchObject({ status: 422, body: { error: { code: 'VALIDATION_FAILED', fields: { [field]: expect.any(String) } } } });
  }
  expect((await db.execute(sql`select 1 from auth_users where email = ${email}`)).rows).toEqual([]);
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
