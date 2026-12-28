import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { POST as enter } from '@/app/api/organizations/[id]/enter/route';
import { GET as list } from '@/app/api/organizations/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import type { Role } from '@/core/shared/permissions';
import { createCompany } from './fixtures';

type Session = { userId: string; organizationId: string | null; sessionId: string };
const session = vi.hoisted(() => ({ current: null as Session | null }));
vi.mock('@/lib/server/session', () => ({ currentIdentity: async () => session.current }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
afterAll(() => db.$client.end());

type Company = Awaited<ReturnType<typeof createCompany>>;
async function person(): Promise<Session> {
  const [userId, sessionId] = [randomUUID(), randomUUID()];
  await db.execute(sql`insert into auth_users (id, name, email, email_verified, phone, terms_version, terms_accepted_at) values (${userId}, 'Persona', ${`${userId}@ejemplo.test`}, true, '7715550100', '1', now())`);
  await db.execute(sql`insert into auth_sessions (id, user_id, token, expires_at) values (${sessionId}, ${userId}, ${randomUUID()}, now() + interval '1 day')`);
  return { userId, sessionId, organizationId: null };
}
async function join(company: Company, { userId }: Session, role: Role, status = 'active') {
  const id = randomUUID();
  await company.run((tx) => tx.execute(sql`insert into team_members (id, organization_id, created_by, user_id, email, role, status) values (${id}, ${company.id}, 'user', ${userId}, ${`${userId}@ejemplo.test`}, ${role}, ${status})`));
  return id;
}
const mine = async () => { const answer = await list(new Request('https://app.test/api/organizations')); return { status: answer.status, body: await answer.json() }; };
const open = async (id: string) => (await enter(new Request('https://app.test/', { method: 'POST' }), { params: Promise.resolve({ id }) })).status;
const activeOf = async ({ sessionId }: Session) => (await db.execute<{ id: string | null }>(sql`select active_organization_id as id from auth_sessions where id = ${sessionId}`)).rows[0]!.id;

test('a person sees only the companies where they work, with their role and their active projects', async () => {
  expect([(await mine()).status, await open(randomUUID())]).toEqual([401, 401]);
  const [owned, visited, left, foreign] = [await createCompany(db), await createCompany(db), await createCompany(db), await createCompany(db)];
  const me = (session.current = await person());
  expect((await mine()).body.items).toEqual([]);
  await join(owned, me, 'admin');
  const resident = await join(visited, me, 'resident');
  // Of the project where they no longer work, nothing is counted.
  await visited.run((tx) => tx.execute(sql`insert into project_members (id, organization_id, created_by, project_id, team_member_id, removed_at) values (${randomUUID()}, ${visited.id}, 'user', ${visited.project}, ${resident}, now())`));
  await join(left, me, 'admin', 'revoked');
  await join(foreign, await person(), 'admin');
  session.current = { ...me, organizationId: owned.id };
  const { items, user_id } = (await mine()).body;
  expect(user_id).toBe(me.userId);
  expect(new Map(items.map(({ id, ...rest }: { id: string }) => [id, rest]))).toEqual(new Map([
    [owned.id, { name: 'Constructora ficticia', role: 'admin', active_projects: 1, current: true }],
    [visited.id, { name: 'Constructora ficticia', role: 'resident', active_projects: 0, current: false }],
  ]));
});

test('changing of company is only of this session, and one of others answers as one that does not exist', async () => {
  const [first, second, left] = [await createCompany(db), await createCompany(db), await createCompany(db)];
  const me = (session.current = await person());
  await join(first, me, 'admin');
  await join(second, me, 'accountant');
  await join(left, me, 'admin', 'revoked');
  expect([await open(first.id), await activeOf(me)]).toEqual([200, first.id]);
  expect([await open(second.id), await activeOf(me)]).toEqual([200, second.id]);
  const foreign = await createCompany(db);
  expect([await open(foreign.id), await open(left.id), await open(randomUUID()), await open('x')]).toEqual([404, 404, 404, 404]);
  expect(await activeOf(me)).toBe(second.id);
});

test('the base lets a person read their own memberships and change none', async () => {
  const company = await createCompany(db);
  const [me, other] = [await person(), await person()];
  await join(company, me, 'resident');
  await join(company, other, 'admin');
  await db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${me.userId}, true)`);
    expect((await tx.execute(sql`select user_id from team_members`)).rows).toEqual([{ user_id: me.userId }]);
    expect((await tx.execute(sql`update team_members set role = 'admin'`)).rowCount).toBe(0);
  });
  expect((await db.execute(sql`select 1 from team_members`)).rows).toEqual([]);
});
