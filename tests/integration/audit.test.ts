import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET } from '@/app/api/audit/route';
import type { EntityType, Role } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => { company = await createCompany(db); });
afterAll(() => db.$client.end());

const as = async (role: Role, projects: string[] = [], where = company) => {
  const session = await signIn(where, role, projects);
  vi.mocked(currentIdentity).mockResolvedValue(session);
  return session.userId;
};
const happen = (summary: string, entityType: EntityType, projectId?: string, userId = 'someone') =>
  company.run((tx) => recordChange(tx, { organizationId: company.id, userId, action: 'quote.update', entityType, entityId: randomUUID(), projectId, summary, before: { cost_cents: 1 }, after: { cost_cents: 2 } }));
const ask = async (query = '') => {
  const answer = await GET(new Request(`https://app.test/api/audit?${query}`));
  return { status: answer.status, body: await answer.json() };
};
const seen = async (query = '') => (await ask(query)).body.data.map(({ summary }: { summary: string }) => summary);

test('each role sees only the activity of records that it can open', async () => {
  const other = randomUUID();
  await happen('cliente', 'client');
  await happen('empresa', 'organization');
  await happen('cotización', 'quote');
  await happen('obra', 'project', company.project);
  await happen('otra obra', 'project', other);
  await happen('cuenta', 'receivable', company.project);
  const expected = {
    admin: ['cuenta', 'otra obra', 'obra', 'cotización', 'empresa', 'cliente'], accountant: ['cuenta', 'otra obra', 'obra', 'cotización', 'cliente'],
    manager: ['cuenta', 'obra', 'cotización', 'empresa', 'cliente'], resident: ['obra'],
  };
  for (const [role, summaries] of Object.entries(expected)) {
    await as(role as Role, [company.project]);
    expect([role, await seen()]).toEqual([role, summaries]);
  }
  await as('resident');
  expect(await seen()).toEqual([]);
  await as('admin', [], await createCompany(db));
  expect(await seen()).toEqual([]);
});

test('an event says who, when and what, without the changed values', async () => {
  const me = await as('admin');
  await company.run((tx) => tx.execute(sql`update team_members set name = 'Roberto López' where user_id = ${me}`));
  await happen('mía', 'quote', undefined, me);
  await happen('del sistema', 'quote', undefined, 'system');
  const { status, body } = await ask();
  expect(status).toBe(200);
  expect(body.data).toEqual([
    expect.objectContaining({ summary: 'del sistema', author_id: 'system', author: null }),
    { id: expect.any(String), at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/), author_id: me, author: 'Roberto López', action: 'quote.update', entity_type: 'quote', entity_id: expect.any(String), project_id: null, summary: 'mía' },
  ]);
});

test('filters by person and project, and goes through every page once', async () => {
  const me = await as('admin');
  // The same instant for all of them: the id decides the order.
  await company.run(async (tx) => {
    for (let i = 0; i < 5; i += 1) await recordChange(tx, { organizationId: company.id, userId: i < 3 ? me : 'other', action: 'project.update', entityType: 'project', entityId: company.project, projectId: i < 2 ? company.project : undefined, summary: `${i}` });
  });
  expect((await seen(`user_id=${me}`)).sort()).toEqual(['0', '1', '2']);
  expect((await seen(`project_id=${company.project.toUpperCase()}`)).sort()).toEqual(['0', '1']);
  const all: string[] = [];
  let cursor: string | null = '';
  do {
    const { body } = await ask(`limit=2${cursor ? `&cursor=${cursor}` : ''}`);
    all.push(...body.data.map(({ summary }: { summary: string }) => summary));
    cursor = body.next_cursor;
  } while (cursor);
  expect([all.length, new Set(all).size]).toEqual([5, 5]);
  const strange = Buffer.from(JSON.stringify(['ayer', randomUUID()])).toString('base64url');
  for (const query of ['project_id=x', 'limit=0', 'user_id=a%00b', `cursor=${strange}`]) expect([query, (await ask(query)).status]).toEqual([query, 422]);
});

test('nobody reads it without a session', async () => {
  vi.mocked(currentIdentity).mockResolvedValue(null);
  expect((await ask()).status).toBe(401);
});
