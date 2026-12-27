import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET, PUT } from '@/app/api/projects/[id]/members/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
type Person = { id: string; session: Awaited<ReturnType<typeof signIn>> };
let company: Awaited<ReturnType<typeof createCompany>>;
let [admin, manager, resident] = [] as unknown as [Person, Person, Person];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  [admin, manager, resident] = [await join('admin'), await join('manager'), await join('resident')];
  use(admin);
});
afterAll(() => db.$client.end());

async function join(role: Role, where = company): Promise<Person> {
  const session = await signIn(where, role);
  const { rows } = await where.run((tx) => tx.execute(sql`update team_members set name = ${role} where user_id = ${session.userId} returning id`));
  return { id: rows[0]!.id as string, session };
}
const use = (person: Person) => void vi.mocked(currentIdentity).mockResolvedValue(person.session);
const on = (id: string = company.project) => ({ params: Promise.resolve({ id }) });
const read = async (id?: string) => { const answer = await GET(new Request('https://app.test/'), on(id)); return { status: answer.status, body: await answer.json() }; };
const put = async (version: number, members: string[]) => {
  const answer = await PUT(new Request('https://app.test/', { method: 'PUT', body: JSON.stringify({ version, members }) }), on());
  return { status: answer.status, body: await answer.json() };
};
const names = (people: { name: string }[]) => people.map(({ name }) => name);

test('people enter and leave the project, and with it what they can see', async () => {
  use(manager);
  expect((await read()).status).toBe(404);
  use(admin);
  expect(await read()).toEqual({ status: 200, body: { version: 1, members: [], available: [admin, manager, resident].map(({ id }, i) => ({ id, name: ['admin', 'manager', 'resident'][i], role: ['admin', 'manager', 'resident'][i], status: 'active' })) } });
  const both = await put(1, [manager.id, resident.id, resident.id]);
  expect([both.status, both.body.version, names(both.body.members), names(both.body.available)]).toEqual([200, 2, ['manager', 'resident'], ['admin']]);
  expect(await put(2, [resident.id, manager.id])).toEqual(both); // the same people, nothing changes
  use(manager);
  expect(names((await put(2, [manager.id])).body.members)).toEqual(['manager']);
  use(resident);
  expect((await read()).status).toBe(404);
  use(admin);
  expect(names((await put(3, [manager.id, resident.id])).body.members)).toEqual(['manager', 'resident']);
  use(resident);
  const seen = await read(company.project.toUpperCase());
  expect([seen.status, Object.keys(seen.body)]).toEqual([200, ['version', 'members']]);
  const { rows } = await company.run((tx) => tx.execute(sql`select summary, project_id from audit_log`));
  expect(rows).toEqual(Array.from({ length: 3 }, () => ({ summary: 'Cambió las personas de la obra Casa de prueba.', project_id: company.project })));
});

test('two changes at once do not erase each other', async () => {
  const answers = await Promise.all([put(1, [manager.id]), put(1, [resident.id])]);
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
  const [saved, late] = answers.toSorted((a, b) => a.status - b.status);
  expect(late!.body.error).toMatchObject({ code: 'VERSION_CONFLICT', current: saved!.body });
});

test('only people of the team enter, and only who is in charge decides', async () => {
  const stranger = await join('resident', await createCompany(db));
  for (const id of [stranger.id, randomUUID() as string]) expect((await put(1, [id])).body.error.fields).toEqual({ members: 'Una de las personas ya no está en tu equipo.' });
  await put(1, [manager.id, resident.id]);
  await company.run((tx) => tx.execute(sql`update team_members set status = 'revoked' where id = ${resident.id}`));
  // Whoever lost access stays in the list until somebody takes them out, and then cannot come back.
  expect((await read()).body.members.map(({ status }: { status: string }) => status)).toEqual(['active', 'revoked']);
  expect(names((await put(2, [manager.id])).body.available)).toEqual(['admin']);
  expect((await put(3, [manager.id, resident.id])).status).toBe(422);
  for (const role of ['resident', 'accountant'] as const) {
    use(await join(role));
    expect([role, (await put(3, [])).status]).toEqual([role, 403]);
  }
  use(await join('manager'));
  expect((await put(3, [])).status).toBe(404);
});
