import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as projects } from '@/app/api/projects/route';
import { PUT as setMembers } from '@/app/api/projects/[id]/members/route';
import { POST } from '@/app/api/settings/team/members/[id]/revoke/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
type Identity = Awaited<ReturnType<typeof signIn>>;
let company: Awaited<ReturnType<typeof createCompany>>;
let [admin, luis, maria]: Identity[] = [];
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  [admin, luis, maria] = [await signIn(company, 'admin'), await signIn(company, 'resident', [company.project]), await signIn(company, 'manager')];
});
afterAll(() => db.$client.end());

const idOf = async (who: Identity | undefined) => (await run(sql`select id from team_members where user_id = ${who!.userId}`))[0]!.id as string;
const revoke = async (who: Identity | undefined, id: string, transfer_to: string | null = null) => {
  vi.mocked(currentIdentity).mockResolvedValueOnce(who!);
  const answer = await POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ transfer_to }) }), { params: Promise.resolve({ id }) });
  return { status: answer.status, error: answer.status === 204 ? undefined : (await answer.json()).error };
};
const ask = async (who: Identity | undefined) => {
  vi.mocked(currentIdentity).mockResolvedValueOnce(who!);
  const answer = await projects(new Request('https://app.test/'));
  const { data, error } = await answer.json();
  return { status: answer.status, code: error?.code, projects: data?.length };
};

test('the next request is refused, and somebody receives the projects', async () => {
  const [id, heir] = [await idOf(luis), await idOf(maria)];
  expect([await ask(luis), await ask(maria)]).toMatchObject([{ projects: 1 }, { projects: 0 }]);
  expect(await revoke(admin, id)).toMatchObject({ status: 422, error: { fields: { transfer_to: 'Elige quién recibe sus obras.' } } });
  expect((await revoke(admin, id, id)).status).toBe(422);
  expect((await revoke(admin, id, heir)).status).toBe(204);
  expect(await ask(luis)).toMatchObject({ status: 403, code: 'MEMBERSHIP_REVOKED' });
  expect(await ask(maria)).toMatchObject({ projects: 1 });
  expect((await revoke(admin, id, heir)).status).toBe(204); // the first answer was lost
  // Another Admin who chose somebody else, or the same one who changed their mind, is not told that it was done.
  const accountant = await idOf(await signIn(company, 'accountant'));
  expect([(await revoke(await signIn(company, 'admin'), id, accountant)).status, (await revoke(admin, id, accountant)).status]).toEqual([409, 409]);
  expect(await run(sql`select summary from audit_log where action = 'team.manage'`)).toEqual([{ summary: `Quitó el acceso de ${luis!.userId}@ejemplo.test y pasó sus obras a ${maria!.userId}@ejemplo.test.` }]);
  expect(await run(sql`select status, revoked_at is not null as dated from team_members where id = ${id}`)).toEqual([{ status: 'revoked', dated: true }]);
});

test('whoever receives the projects keeps theirs, and cannot be leaving at the same time', async () => {
  const theirs = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${theirs}, organization_id, 'user', client_id, 'Bodega', 'Puebla', 100, 0.16, '2026-01-05', 30 from projects limit 1`);
  const ana = await signIn(company, 'resident', [theirs]);
  const [id, heir] = [await idOf(luis), await idOf(ana)];
  const other = await signIn(company, 'admin');
  const [passed, left] = await Promise.all([revoke(admin, id, heir), revoke(other, heir, await idOf(maria))]);
  expect(left.status).toBe(204);
  expect([204, 422]).toContain(passed.status);
  // Nobody without access keeps a project, and none is left without its person.
  expect(await run(sql`select 1 from project_members p join team_members m on m.id = p.team_member_id where p.removed_at is null and m.status = 'revoked'`)).toEqual([]);
  if (passed.status === 422) await revoke(admin, id, await idOf(maria));
  expect(await ask(maria)).toMatchObject({ projects: 2 });
});

test('the company never loses its last Admin', async () => {
  expect((await revoke(admin, await idOf(admin))).status).toBe(403);
  const other = await signIn(company, 'admin');
  const both = await Promise.all([revoke(admin, await idOf(other)), revoke(other, await idOf(admin))]);
  expect(both.map(({ status }) => status).sort()).toEqual([204, 403]);
  expect(await run(sql`select count(*)::int as admins from team_members where role = 'admin' and status = 'active'`)).toEqual([{ admins: 1 }]);
});

test('only an Admin takes an access away, and only in their company', async () => {
  const id = await idOf(maria);
  for (const role of ['manager', 'resident', 'accountant'] as const) expect((await revoke(await signIn(company, role), id)).status).toBe(403);
  const stranger = await createCompany(db);
  expect((await revoke(await signIn(stranger, 'admin'), id)).status).toBe(404);
  const outsider = (await stranger.run((tx) => tx.execute<{ id: string }>(sql`select id from team_members limit 1`))).rows[0]!.id;
  expect((await revoke(admin, await idOf(luis), outsider)).status).toBe(422);
  expect([(await revoke(admin, randomUUID())).status, (await revoke(admin, 'x')).status]).toEqual([404, 404]);
  expect(await ask(maria)).toMatchObject({ status: 200 });
});

test('nobody is added to a project while their access is being taken away', async () => {
  const id = await idOf(maria);
  const [{ version }] = await run(sql`select version from projects where id = ${company.project}`) as [{ version: number }];
  let adding: Promise<Response> | undefined;
  await company.run(async (tx) => {
    await tx.execute(sql`update team_members set status = 'revoked' where id = ${id}`);
    vi.mocked(currentIdentity).mockResolvedValueOnce(admin!);
    adding = setMembers(new Request('https://app.test/', { method: 'PUT', body: JSON.stringify({ version, members: [id] }) }), { params: Promise.resolve({ id: company.project }) });
    // It arrives while the other change is not saved yet: it either waits for it or has already answered.
    await Promise.race([adding, new Promise((resolve) => setTimeout(resolve, 1500))]);
  });
  expect((await adding!).status).toBe(422);
  expect(await run(sql`select 1 from project_members where team_member_id = ${id} and removed_at is null`)).toEqual([]);
});

test('a cancelled invitation is not told as an access that somebody took away', async () => {
  const invited = randomUUID();
  await run(sql`insert into team_members (id, organization_id, created_by, email, role, status) select ${invited}, organization_id, 'user', 'nadie@ejemplo.test', 'resident', 'revoked' from projects limit 1`);
  expect((await revoke(admin, invited)).status).toBe(404);
});
