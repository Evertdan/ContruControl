import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as accept } from '@/app/api/invitations/[token]/accept/route';
import { DELETE as cancel, POST as resend } from '@/app/api/settings/team/invitations/[id]/route';
import { POST as invite } from '@/app/api/settings/team/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { sendMail } from '@/lib/server/mail';
import { currentIdentity } from '@/lib/server/session';
import { newShareToken } from '@/lib/server/share-token';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
vi.mock('@/lib/server/mail', () => ({ sendMail: vi.fn(async () => {}) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let admin: Awaited<ReturnType<typeof signIn>>;
let email = '';
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
  vi.stubEnv('APP_URL', 'https://app.test');
});
beforeEach(async () => {
  company = await createCompany(db);
  admin = await signIn(company, 'admin');
  email = `ana-${randomUUID()}@despacho.test`;
  vi.mocked(sendMail).mockClear();
});
afterAll(() => db.$client.end());

const account = async (address: string, isVerified = true) => {
  const [userId, sessionId] = [randomUUID(), randomUUID()];
  await db.execute(sql`insert into auth_users (id, name, email, email_verified, phone, terms_version, terms_accepted_at) values (${userId}, 'Ana Torres', ${address}, ${isVerified}, '7715550100', '1', now())`);
  await db.execute(sql`insert into auth_sessions (id, user_id, token, expires_at) values (${sessionId}, ${userId}, ${randomUUID()}, now() + interval '1 day')`);
  return { userId, sessionId, organizationId: null };
};
type Identity = Awaited<ReturnType<typeof currentIdentity>>;
const post = (body: object = {}) => new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) });
const asAdmin = async (ask: () => Promise<Response>) => { vi.mocked(currentIdentity).mockResolvedValue(admin); return ask(); };
const linkOf = () => /invitacion\/(\S+)/.exec(vi.mocked(sendMail).mock.calls.at(-1)![0].text)![1]!;
const invited = async (role = 'resident') => {
  const answer = await asAdmin(() => invite(post({ email, role, project_ids: role === 'resident' ? [company.project] : [] })));
  return { id: (await answer.json()).member.id as string, token: linkOf() };
};
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const open = async (who: Identity, token: string) => {
  vi.mocked(currentIdentity).mockResolvedValue(who);
  const answer = await accept(post(), { params: Promise.resolve({ token }) });
  return { status: answer.status, body: await answer.json() };
};
const member = async () => (await run(sql`select status, role, user_id, name from team_members where email = ${email}`))[0];

test('the invited person joins with the account they already had, and accepting twice adds them once', async () => {
  const { id, token } = await invited();
  const ana = await account(email);
  expect(await Promise.all([open(ana, token), open(ana, token)])).toEqual([{ status: 200, body: { id: company.id } }, { status: 200, body: { id: company.id } }]);
  expect(await run(sql`select id, status, role, user_id, name from team_members where email = ${email}`)).toEqual([{ id, status: 'active', role: 'resident', user_id: ana.userId, name: 'Ana Torres' }]);
  expect(await run(sql`select project_id from project_members where team_member_id = ${id} and removed_at is null`)).toEqual([{ project_id: company.project }]);
  expect((await db.execute(sql`select active_organization_id from auth_sessions where id = ${ana.sessionId}`)).rows).toEqual([{ active_organization_id: company.id }]);
  expect(await run(sql`select created_by from audit_log where summary = 'Aceptó la invitación como Residente.'`)).toEqual([{ created_by: ana.userId }]);
  expect((await open(await account(`otra-${email}`), token)).status).toBe(404); // the link of somebody who already joined
});

test('only the verified email that was invited can accept', async () => {
  const { token } = await invited();
  expect((await open(null, token)).status).toBe(401);
  expect(await open(await account(`otra-${email}`), token)).toMatchObject({ status: 403, body: { error: { message: expect.stringContaining('otro correo') } } });
  expect((await open(await account(email, false), token)).status).toBe(403);
  expect(await member()).toMatchObject({ status: 'pending', user_id: null });
});

test('who already has a place with another email does not take two', async () => {
  const { token } = await invited();
  const ana = await account(email);
  await company.run((tx) => tx.execute(sql`insert into team_members (id, organization_id, created_by, user_id, email, role, status) values (${randomUUID()}, ${company.id}, 'user', ${ana.userId}, ${`antes-${email}`}, 'resident', 'active')`));
  expect(await open(ana, token)).toMatchObject({ status: 422, body: { error: { message: expect.stringContaining('Ya tienes un lugar') } } });
  expect(await member()).toMatchObject({ status: 'pending', user_id: null });
});

test('an invalid, expired, replaced or cancelled invitation is refused in the same way', async () => {
  const { id, token } = await invited();
  const ana = await account(email);
  const answers = [await open(ana, 'nada'), await open(ana, newShareToken(company.id).token)];
  await run(sql`update team_members set invitation_expires_at = now() where id = ${id}`);
  answers.push(await open(ana, token));
  await asAdmin(() => resend(post(), on(id)));
  const renewed = linkOf();
  answers.push(await open(ana, token));
  await asAdmin(() => cancel(post(), on(id)));
  answers.push(await open(ana, renewed));
  expect(new Set(answers.map(({ status, body }) => `${status} ${body.error.message}`))).toEqual(new Set(['404 Esta invitación ya no funciona. Pide a tu empresa que te envíe otra.']));
  expect(await member()).toMatchObject({ status: 'revoked', user_id: null });
});

test('who left comes back with the new role and the same history', async () => {
  const { id, token } = await invited();
  const ana = await account(email);
  await open(ana, token);
  await run(sql`update team_members set status = 'revoked', revoked_at = now() where id = ${id}`);
  expect((await open(ana, token)).status).toBe(404);
  const again = await invited('accountant');
  expect(again.id).toBe(id);
  expect((await open(ana, again.token)).status).toBe(200);
  expect(await member()).toMatchObject({ status: 'active', role: 'accountant', user_id: ana.userId });
});

test('somebody who tries many links has to wait, and it does not stop anybody else', async () => {
  const [ana, luis] = [await account(email), await account(`luis-${randomUUID()}@despacho.test`)];
  const answers = [];
  for (let attempt = 0; attempt < 31; attempt += 1) answers.push((await open(ana, 'inventado')).status);
  expect(answers).toEqual([...Array(30).fill(404), 429]);
  expect((await open(luis, 'inventado')).status).toBe(404);
});
