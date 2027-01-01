import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { auth } from '@/lib/server/auth';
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

test('our base keeps the person and the session, and neither the password nor the code can be read', async () => {
  const email = `${randomUUID()}@ejemplo.test`;
  const password = 'Obra segura 1';
  const { user } = await auth().api.signUpEmail({ body: { name: 'Persona de Prueba', email, password, phone: '7715550100', termsVersion: '1', termsAcceptedAt: new Date(), termsIp: '203.0.113.7', termsHash: 'x', acceptsPromotions: false } });
  await auth().api.sendVerificationOTP({ body: { email, type: 'email-verification' } });
  const code = vi.mocked(sendMail).mock.calls.at(-1)![0].text.match(/\b\d{6}\b/)![0];
  const { rows } = await db.execute<{ kept: string }>(sql`select (select json_agg(a) from auth_accounts a where user_id = ${user.id})::text || (select json_agg(v) from auth_verifications v)::text as kept`);
  expect(rows[0]!.kept).toContain(user.id);
  expect(rows[0]!.kept).not.toContain(password);
  expect(rows[0]!.kept).not.toContain(code);

  expect(await currentIdentity()).toBeNull();
  const { headers } = await auth().api.verifyEmailOTP({ body: { email, otp: code }, returnHeaders: true });
  seen.headers = new Headers({ cookie: headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ') });
  expect(await currentIdentity()).toEqual({ userId: user.id, organizationId: null, sessionId: expect.any(String) });
  await db.execute(sql`delete from auth_sessions where user_id = ${user.id}`);
  expect(await currentIdentity()).toBeNull();
});

test('a connection that the database closes does not stop the app', async () => {
  const pool = auth().options.database as pg.Pool;
  await pool.query('select 1');
  const failed = new Promise((resolve) => pool.once('error', resolve));
  const { rows } = await pool.query('select pg_backend_pid() as pid');
  await db.execute(sql`select pg_terminate_backend(${rows[0].pid})`);
  await failed;
  expect(pool.listenerCount('error')).toBe(1); // ours stays when the one of this test leaves
  expect((await pool.query('select 1 as one')).rows).toEqual([{ one: 1 }]);
});
