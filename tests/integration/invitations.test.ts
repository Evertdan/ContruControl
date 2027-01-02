import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { DELETE as cancel, POST as resend } from '@/app/api/settings/team/invitations/[id]/route';
import { GET as list, POST as invite } from '@/app/api/settings/team/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import type { Role } from '@/core/shared/permissions';
import { sendMail } from '@/lib/server/mail';
import { currentIdentity } from '@/lib/server/session';
import { readShareToken } from '@/lib/server/share-token';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
vi.mock('@/lib/server/mail', () => ({ sendMail: vi.fn(async () => {}) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const as = async (role: Role) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, [company.project]));
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
  vi.stubEnv('APP_URL', 'https://app.test');
});
beforeEach(async () => {
  company = await createCompany(db);
  await as('admin');
  vi.mocked(sendMail).mockReset().mockResolvedValue();
});
afterAll(() => db.$client.end());

const answerOf = async (answer: Response) => ({ status: answer.status, body: answer.status === 204 ? null : await answer.json() });
const send = async (changes: object = {}) => answerOf(await invite(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ email: 'Ana@Despacho.test ', role: 'resident', project_ids: [company.project], ...changes }) })));
const on = async (action: typeof resend, id: string) => answerOf(await action(new Request('https://app.test/', { method: 'POST' }), { params: Promise.resolve({ id }) }));
const team = async () => (await answerOf(await list(new Request('https://app.test/')))).body.items;
const linkOf = (call = -1) => /invitacion\/(\S+)/.exec(vi.mocked(sendMail).mock.calls.at(call)![0].text)![1]!;
const saved = async () => (await run(sql`select invitation_hash as hash, invitation_expires_at::date - now()::date as days from team_members where email = 'ana@despacho.test'`))[0];

test('an Admin invites with a role and projects, and the link only travels in the email', async () => {
  const { status, body } = await send();
  expect({ status, body }).toMatchObject({ status: 201, body: { email_sent: true, member: { email: 'ana@despacho.test', role: 'resident', status: 'pending', project_ids: [company.project], is_me: false, last_access_at: null } } });
  expect(vi.mocked(sendMail).mock.calls[0]![0]).toMatchObject({ to: 'ana@despacho.test', text: expect.stringContaining('como Residente') });
  expect(JSON.stringify(body)).not.toMatch(/hash|user_id/);
  expect(await saved()).toEqual({ hash: readShareToken(linkOf())!.hash, days: 7 });
  const people = await team();
  expect(people.map(({ email, is_me }: { email: string; is_me: boolean }) => [email, is_me])).toContainEqual(['ana@despacho.test', false]);
  expect(people.filter((one: { is_me: boolean }) => one.is_me)).toEqual([expect.objectContaining({ role: 'admin', last_access_at: expect.any(String) })]);
  expect(await run(sql`select summary from audit_log where action = 'team.manage'`)).toEqual([{ summary: 'Invitó a ana@despacho.test como Residente.' }]);

  // The same invitation again, as when the answer is lost, writes no other email; another role must be said.
  expect(await send()).toMatchObject({ status: 200, body: { member: { id: body.member.id } } });
  expect(await send({ role: 'manager' })).toMatchObject({ status: 422, body: { error: { fields: { email: expect.stringContaining('ya tiene una invitación') } } } });
  expect(sendMail).toHaveBeenCalledTimes(1);
});

test('sending it again changes the link, and cancelling frees the email and the place', async () => {
  const { body: { member: { id } } } = await send();
  await run(sql`update team_members set invitation_expires_at = now() - interval '1 day' where id = ${id}`);
  expect(await on(resend, id)).toMatchObject({ status: 200, body: { email_sent: true, member: { status: 'pending' } } });
  expect(linkOf()).not.toBe(linkOf(0));
  expect(await saved()).toEqual({ hash: readShareToken(linkOf())!.hash, days: 7 });
  expect((await on(resend, id)).status).toBe(429);
  expect(await saved()).toMatchObject({ hash: readShareToken(linkOf())!.hash }); // the one that was sent still works

  expect([(await on(cancel, id)).status, (await on(cancel, id)).status, (await on(resend, id)).status, (await on(cancel, randomUUID())).status, (await on(cancel, 'x')).status]).toEqual([204, 204, 404, 404, 404]);
  expect(await saved()).toMatchObject({ hash: null });
  expect((await team()).some((one: { id: string }) => one.id === id)).toBe(false);
  expect(await send({ role: 'accountant' })).toMatchObject({ status: 201, body: { member: { id, role: 'accountant', project_ids: [] } } });
});

test('when the email does not leave, the invitation stays and it says so', async () => {
  vi.mocked(sendMail).mockRejectedValue(new Error('no server'));
  const failed = { email_sent: false, member: { status: 'pending', expires_at: null } };
  expect(await send()).toMatchObject({ status: 201, body: failed });
  // Trying again does not say that it left: it is sent, and only once.
  expect(await send()).toMatchObject({ status: 200, body: failed });
  vi.mocked(sendMail).mockClear().mockResolvedValue();
  const { body: { member: { id } } } = await send();
  expect(await send()).toMatchObject({ status: 200, body: { email_sent: true, member: { id, expires_at: expect.any(String) } } });
  expect([vi.mocked(sendMail).mock.calls.length, await saved()]).toEqual([1, { hash: readShareToken(linkOf())!.hash, days: 7 }]);
  // While another one does not leave, the link that was sent still works.
  vi.mocked(sendMail).mockRejectedValue(new Error('no server'));
  const { hash } = (await saved())!;
  expect(await on(resend, id)).toMatchObject({ status: 200, body: { email_sent: false } });
  expect(await saved()).toMatchObject({ hash });
  // One that expired is sent again.
  vi.mocked(sendMail).mockClear().mockResolvedValue();
  await run(sql`update team_members set invitation_expires_at = now() where id = ${id}`);
  expect(await send()).toMatchObject({ status: 200, body: { email_sent: true } });
  expect(sendMail).toHaveBeenCalledTimes(1);
});

test('an email that arrives late does not revive an invitation that was cancelled', async () => {
  let leave = () => {};
  vi.mocked(sendMail).mockImplementationOnce(() => new Promise((done) => { leave = done; }));
  const slow = send();
  await vi.waitFor(() => expect(sendMail).toHaveBeenCalledTimes(1), 10_000);
  expect((await send()).status).toBe(429); // the same one, while it leaves
  expect(sendMail).toHaveBeenCalledTimes(1);
  await on(cancel, (await run(sql`select id from team_members where email = 'ana@despacho.test'`))[0]!.id as string);
  await send({ role: 'accountant' });
  const { hash } = (await saved())!;
  leave();
  expect((await slow).body.email_sent).toBe(false);
  expect(await saved()).toMatchObject({ hash });
});

test('refuses who already is in the team, projects of others and one more than the plan', async () => {
  const [{ email }] = (await run(sql`select email from team_members where role = 'admin' and status = 'active' order by created_at desc limit 1`)) as [{ email: string }];
  expect(await send({ email })).toMatchObject({ status: 422, body: { error: { fields: { email: 'Esta persona ya está en tu equipo.' } } } });
  expect(await send({ project_ids: [randomUUID()] })).toMatchObject({ status: 422, body: { error: { fields: { project_ids: expect.any(String) } } } });
  expect(await send({ email: 'x', role: 'owner' })).toMatchObject({ status: 422, body: { error: { fields: { email: expect.any(String), role: 'Elige un rol.' } } } });
  await run(sql`insert into team_members (id, organization_id, created_by, email, role) select gen_random_uuid(), ${company.id}, 'user', n || '@lleno.test', 'resident' from generate_series(1, 10) n`);
  expect(await send()).toMatchObject({ status: 402, body: { error: { code: 'PLAN_LIMIT_REACHED', message: 'Tu plan incluye 10 usuarios. Para agregar a alguien, quita un acceso o cancela una invitación.' } } });
  expect([vi.mocked(sendMail).mock.calls.length, await saved()]).toEqual([0, undefined]);
});

test('a manager only consults the team, and the rest do not see it', async () => {
  const { body: { member: { id } } } = await send();
  for (const [role, read] of [['manager', 200], ['resident', 403], ['accountant', 403]] as const) {
    await as(role);
    expect([role, (await list(new Request('https://app.test/'))).status, (await send({ email: 'otra@ejemplo.test' })).status, (await on(resend, id)).status, (await on(cancel, id)).status]).toEqual([role, read, 403, 403, 403]);
  }
});

test('coming back is noted without changing the version of the member', async () => {
  const [before] = await run(sql`select version, last_access_at from team_members where status = 'active' order by created_at desc limit 1`);
  await team();
  const [after] = await run(sql`select version, last_access_at from team_members where status = 'active' order by created_at desc limit 1`);
  expect([before!.last_access_at, after!.version]).toEqual([null, before!.version]);
  expect(after!.last_access_at).not.toBeNull();
});
