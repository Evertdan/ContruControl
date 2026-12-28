import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as projects } from '@/app/api/projects/route';
import { GET as getPeople, PUT } from '@/app/api/projects/[id]/members/route';
import { PATCH } from '@/app/api/settings/team/members/[id]/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
type Identity = Awaited<ReturnType<typeof signIn>>;
let company: Awaited<ReturnType<typeof createCompany>>;
let admin: Identity;
let luis: Identity;
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  [admin, luis] = [await signIn(company, 'admin'), await signIn(company, 'resident', [company.project])];
});
afterAll(() => db.$client.end());

const memberOf = async ({ userId }: Identity) => (await run(sql`select id, version, role from team_members where user_id = ${userId}`))[0] as { id: string; version: number; role: string };
const edit = async (who: Identity, id: string, body: object) => {
  vi.mocked(currentIdentity).mockResolvedValueOnce(who);
  const answer = await PATCH(new Request('https://app.test/', { method: 'PATCH', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
  return { status: answer.status, body: await answer.json() };
};
const seen = async (who: Identity) => {
  vi.mocked(currentIdentity).mockResolvedValueOnce(who);
  const answer = await projects(new Request('https://app.test/'));
  return ((await answer.json()).data as object[]).map((one) => 'contract_cents' in one);
};

test('another role and other projects apply in the next request', async () => {
  const { id, version } = await memberOf(luis);
  expect(await seen(luis)).toEqual([false]); // one project, without its money
  const manager = await edit(admin, id, { version, role: 'manager', project_ids: [company.project] });
  expect(manager).toMatchObject({ status: 200, body: { role: 'manager', project_ids: [company.project] } });
  expect(JSON.stringify(manager.body)).not.toContain('user_id');
  expect(await seen(luis)).toEqual([true]);
  const none = await edit(admin, id, { version: manager.body.version, role: 'manager', project_ids: [] });
  expect(await seen(luis)).toEqual([]);
  expect((await edit(admin, id, { version: none.body.version, role: 'accountant', project_ids: [company.project] })).body.project_ids).toEqual([]); // sees them all, so none is assigned
  expect(await seen(luis)).toEqual([true]);
  expect(await run(sql`select summary, changes from audit_log where action = 'team.manage' order by created_at limit 1`)).toEqual([{ summary: expect.stringMatching(/^Cambió el rol de .* a Gerente\.$/), changes: expect.objectContaining({ role: expect.anything() }) }]);
});

test('sending the same again changes nothing, and an old version is refused with the current data', async () => {
  const { id, version } = await memberOf(luis);
  const wanted = { version, role: 'manager', project_ids: [company.project] };
  const first = await edit(admin, id, wanted);
  expect(await edit(admin, id, wanted)).toEqual(first);
  const late = await edit(admin, id, { ...wanted, role: 'resident' });
  expect(late).toMatchObject({ status: 409, body: { error: { code: 'VERSION_CONFLICT', current: { role: 'manager', version: first.body.version } } } });
  expect(JSON.stringify(late.body)).not.toContain('user_id');
  expect((await memberOf(luis)).role).toBe('manager');
});

test('assigning a project while an Admin edits the person is not lost, in either way', async () => {
  const people = async (body?: object) => {
    vi.mocked(currentIdentity).mockResolvedValueOnce(admin);
    const context = { params: Promise.resolve({ id: company.project }) };
    const answer = await (body ? PUT(new Request('https://app.test/', { method: 'PUT', body: JSON.stringify(body) }), context) : getPeople(new Request('https://app.test/'), context));
    return { status: answer.status, body: await answer.json() };
  };
  const { id, version } = await memberOf(luis);
  const project = (await people()).body;
  expect(project.members.map((one: { id: string }) => one.id)).toEqual([id]);
  expect((await people({ version: project.version, members: [] })).status).toBe(200);
  expect((await edit(admin, id, { version, role: 'manager', project_ids: [company.project] })).status).toBe(409);
  const now = (await people()).body;
  expect((await edit(admin, id, { version: (await memberOf(luis)).version, role: 'manager', project_ids: [company.project] })).status).toBe(200);
  expect((await people({ version: now.version, members: [] })).status).toBe(409);
});

test('nobody changes their own role, so the company always keeps an Admin', async () => {
  const other = await signIn(company, 'admin');
  const [mine, theirs] = [await memberOf(admin), await memberOf(other)];
  expect((await edit(admin, mine.id, { version: mine.version, role: 'resident', project_ids: [] })).status).toBe(403);
  const both = await Promise.all([edit(admin, theirs.id, { version: theirs.version, role: 'resident', project_ids: [] }), edit(other, mine.id, { version: mine.version, role: 'resident', project_ids: [] })]);
  expect(both.map(({ status }) => status).sort()).toEqual([200, 403]);
  expect(await run(sql`select count(*)::int as admins from team_members where role = 'admin' and status = 'active'`)).toEqual([{ admins: 1 }]);
});

test('only an Admin changes who works in the company, with projects of the company', async () => {
  const { id, version } = await memberOf(luis);
  const body = { version, role: 'manager', project_ids: [company.project] };
  for (const role of ['manager', 'resident', 'accountant'] as const) expect((await edit(await signIn(company, role), id, body)).status).toBe(403);
  const stranger = await createCompany(db);
  expect(await edit(admin, id, { ...body, project_ids: [stranger.project] })).toMatchObject({ status: 422, body: { error: { fields: { project_ids: expect.any(String) } } } });
  expect((await edit(await signIn(stranger, 'admin'), id, body)).status).toBe(404);
  expect((await edit(admin, id, { version, role: 'manager' })).status).toBe(422); // without the projects it would take them all
  await run(sql`update team_members set status = 'revoked' where id = ${id}`);
  expect((await edit(admin, id, body)).status).toBe(404);
  expect((await edit(admin, randomUUID(), body)).status).toBe(404);
});
