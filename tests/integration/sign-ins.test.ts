import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { POST } from '@/app/api/auth/[action]/route';
import { getActivity } from '@/core/activity/application/get-activity';
import type { Role } from '@/core/shared/permissions';
import { recordSignIn } from '@/db/activity';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { sendMail } from '@/lib/server/mail';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/mail', () => ({ sendMail: vi.fn(async () => {}) }));
// The real one, unless a test makes it fail.
vi.mock('@/db/activity', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/db/activity')>();
  return { ...real, recordSignIn: vi.fn(real.recordSignIn) };
});

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  for (const [name, value] of Object.entries({ DATABASE_URL: url, APP_URL: 'https://app.test', BETTER_AUTH_SECRET: 'x'.repeat(32) })) vi.stubEnv(name, value);
});
afterAll(() => db.$client.end());

const password = 'Obra segura 1';
type Company = Awaited<ReturnType<typeof createCompany>>;

async function call(action: string, body: object, cookie = '') {
  const headers = { origin: 'https://app.test', cookie, 'x-forwarded-for': randomUUID() };
  const response = await POST(new Request(`https://app.test/api/auth/${action}`, { method: 'POST', headers, body: JSON.stringify(body) }), { params: Promise.resolve({ action }) });
  return { status: response.status, cookie: response.headers.getSetCookie().map((one) => one.split(';')[0]).join('; ') };
}

const join = (company: Company, userId: string, status: 'active' | 'pending' | 'revoked' = 'active', role: Role = 'resident') =>
  company.run((tx) => tx.execute(sql`insert into team_members (id, organization_id, created_by, user_id, email, name, role, status) values (${randomUUID()}, ${company.id}, 'user', ${userId}, ${`${userId}@ejemplo.test`}, 'Persona de Prueba', ${role}, ${status})`));

/** Starts a registration; `verify` ends it, which opens the first session. */
async function register() {
  const email = `${randomUUID()}@ejemplo.test`;
  const started = await call('sign-up', { name: 'Persona de Prueba', email, phone: '771 555 0100', password, accept_terms: true });
  const code = vi.mocked(sendMail).mock.calls.at(-1)![0].text.match(/\b\d{6}\b/)![0];
  const { rows } = await db.execute<{ id: string }>(sql`select id from auth_users where email = ${email}`);
  return { email, userId: rows[0]!.id, verify: () => call('verify', { email, code }, started.cookie) };
}

const recorded = (company: Company) =>
  company.run(async (tx) => ({
    audit: (await tx.execute(sql`select created_by, action, entity_type, entity_id, project_id, summary, changes from audit_log order by created_at`)).rows,
    forPhones: (await tx.execute(sql`select 1 from change_log`)).rows.length,
  }));
const entry = (company: Company, userId: string) => ({ created_by: userId, action: 'session.open', entity_type: 'organization', entity_id: company.id, project_id: null, summary: 'Inició sesión', changes: {} });

test('each entry appears in every company where the person works now, and only there', async () => {
  const person = await register();
  await person.verify();
  const [first, second, pending, revoked] = [await createCompany(db), await createCompany(db), await createCompany(db), await createCompany(db)];
  await join(first, person.userId);
  await join(second, person.userId);
  await join(pending, person.userId, 'pending');
  await join(revoked, person.userId, 'revoked');

  expect((await call('sign-in', { email: person.email, password })).status).toBe(200);

  for (const company of [first, second]) expect(await recorded(company)).toEqual({ audit: [entry(company, person.userId)], forPhones: 0 });
  for (const company of [pending, revoked]) expect((await recorded(company)).audit).toEqual([]);
});

test('the session that ends a registration is recorded too', async () => {
  const person = await register();
  const company = await createCompany(db);
  await join(company, person.userId);
  expect((await person.verify()).status).toBe(200);
  expect(await recorded(company)).toEqual({ audit: [entry(company, person.userId)], forPhones: 0 });
});

test('a failed attempt is not recorded', async () => {
  const person = await register();
  await person.verify();
  const company = await createCompany(db);
  await join(company, person.userId);
  expect((await call('sign-in', { email: person.email, password: 'Otra clave 1' })).status).toBe(401);
  expect((await recorded(company)).audit).toEqual([]);
});

test('only who reads the company sees the entries', async () => {
  const person = await register();
  await person.verify();
  const company = await createCompany(db);
  await join(company, person.userId);
  await call('sign-in', { email: person.email, password });
  const seenBy = async (role: Role) =>
    (await getActivity({ ...(await signIn(company, role, [company.project])), role, projectIds: [company.project], sessionId: 'session' } as never, new URLSearchParams(), db)).data.map(({ summary }) => summary);
  expect(await seenBy('admin')).toEqual(['Inició sesión']);
  expect(await seenBy('manager')).toEqual(['Inició sesión']);
  expect(await seenBy('accountant')).toEqual([]);
  expect(await seenBy('resident')).toEqual([]);
});

test('a failure of the record does not stop the entry', async () => {
  const person = await register();
  vi.mocked(recordSignIn).mockRejectedValueOnce(new Error('the base failed'));
  expect((await person.verify()).cookie).toContain('session_token');
  vi.mocked(recordSignIn).mockRejectedValueOnce(new Error('the base failed'));
  const again = await call('sign-in', { email: person.email, password });
  expect(again.status).toBe(200);
  expect(again.cookie).toContain('session_token');
});
