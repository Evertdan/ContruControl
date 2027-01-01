import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as READ } from '@/app/api/notifications/[id]/read/route';
import { POST as READ_ALL } from '@/app/api/notifications/read/route';
import { GET as LIST } from '@/app/api/notifications/route';
import { GET as PREFERENCES, PATCH } from '@/app/api/settings/notifications/route';
import { watchAll } from '@/core/notifications/application/watch';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { notify } from '@/db/notifications';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let userId = '';
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => { company = await createCompany(db); await enter(); });
afterAll(() => db.$client.end());

const enter = async (role: 'admin' | 'resident' = 'admin') => {
  const identity = await signIn(company, role);
  userId = identity.userId;
  vi.mocked(currentIdentity).mockResolvedValue(identity);
};
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const send = (body: unknown) => new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) });
const list = async (query = '') => (await answerOf(LIST(new Request(`https://app.test/${query}`)))).body;
const titles = async (query = '') => (await list(query)).data.map(({ title }: { title: string }) => title);
const read = (id: string) => answerOf(READ(new Request('https://app.test/', { method: 'POST' }), { params: Promise.resolve({ id }) }));
/** One notice each minute, in order. */
async function notice(title: string, minute: number, { severity = 'warning', type = 'approvals', key = `watch:${title}`, user = userId } = {}) {
  const id = randomUUID();
  await run(sql`insert into notifications (id, organization_id, created_by, user_id, type, severity, title, dedupe_key, created_at) values (${id}, ${company.id}, 'system', ${user}, ${type}, ${severity}, ${title}, ${key}, now() - interval '1 hour' + ${minute}::int * interval '1 minute')`);
  return id;
}

test('the newest goes first, by views and pages, without the ones that ended', async () => {
  await notice('Gasto', 1);
  await notice('Lista', 2, { severity: 'critical', type: 'attendance' });
  await notice('Aceptada', 3, { severity: 'info', key: 'approvals:quote:1' });
  await run(sql`update notifications set resolved_at = now() where id = ${await notice('Terminado', 4)}`);
  await notice('De otra persona', 5, { user: 'another' });
  expect(await titles()).toEqual(['Aceptada', 'Lista', 'Gasto']);
  expect(await titles('?view=critical')).toEqual(['Lista']);
  expect(await titles('?view=to_approve')).toEqual(['Gasto']);
  const first = await list('?limit=2');
  expect(first).toMatchObject({ unread: 3, data: [{ is_read: false, type: 'approvals' }, { severity: 'critical' }] });
  expect(await titles(`?limit=2&cursor=${first.next_cursor}`)).toEqual(['Gasto']);
  expect((await answerOf(LIST(new Request('https://app.test/?view=otra')))).status).toBe(422);
});

test('one is read by its owner only, and all only until what was on the screen', async () => {
  const [first, foreign] = [await notice('Primero', 1), await notice('De otra persona', 1, { user: 'another' })];
  await notice('Segundo', 2);
  expect(await read(first)).toEqual({ status: 200, body: { unread: 1 } });
  expect((await read(first)).status).toBe(200);
  expect([(await read(foreign)).status, (await read('otro')).status]).toEqual([404, 404]);
  const { data } = await list();
  await notice('Llegó después', 3);
  expect((await answerOf(READ_ALL(send({ until: data[0].created_at })))).body).toEqual({ unread: 1 });
  expect((await list()).data.map((one: { is_read: boolean }) => one.is_read)).toEqual([false, true, true]);
  expect((await answerOf(READ_ALL(send({})))).status).toBe(422);
  expect(await run(sql`select read_at from notifications where id = ${foreign}`)).toEqual([{ read_at: null }]);
});

test('each person chooses what and where, and changes one thing at a time', async () => {
  const edit = async (body: unknown) => (await answerOf(PATCH(send(body)))).body;
  expect((await answerOf(PREFERENCES(new Request('https://app.test/')))).body).toEqual({ types: ['receivables', 'approvals', 'projects', 'stock', 'attendance', 'equipment'], push: false, email: true, push_key: null }); // `push` is of this device, and it was never turned on here
  expect(await edit({ email: false })).toMatchObject({ push: true, email: false });
  expect(await edit({ types: ['attendance', 'approvals', 'approvals'] })).toEqual({ types: ['approvals', 'attendance'], push: true, email: false });
  expect((await edit({ types: ['otro'] })).error.fields).toBeDefined();
  await Promise.all([edit({ push: false }), edit({ email: true }), edit({ types: ['stock'] })]);
  expect(await edit({})).toEqual({ types: ['stock'], push: false, email: true });
  await enter('resident');
  await run(sql`insert into user_settings (user_id, name) values (${userId}, 'Persona ficticia')`); // a profile without choices
  expect((await answerOf(PREFERENCES(new Request('https://app.test/')))).body.types).toHaveLength(6);
  expect((await answerOf(PREFERENCES(new Request('https://app.test/')))).body.email).toBe(true);
});

test('a silenced type is not told, closes what was open, and comes back if it is still true', async () => {
  await run(sql`insert into receivables (id, organization_id, created_by, debtor_name, source_type, description, due_date, subtotal_cents, total_cents) values (${randomUUID()}, ${company.id}, 'user', 'Familia García', 'other', 'Renta', '2026-01-05', 10000, 10000)`);
  const event = (period: string) => company.run((tx) => notify(tx, { organizationId: company.id, userId, type: 'approvals', severity: 'info', title: 'Gasto autorizado', body: '', entityType: 'expense', entityId: randomUUID(), period }));
  await watchAll(db, [company.id]);
  expect(await titles()).toEqual(['Cobro vencido']);
  await PATCH(send({ types: ['stock'] }));
  await event('one');
  await watchAll(db, [company.id]);
  expect(await titles()).toEqual([]);
  await PATCH(send({ types: ['receivables', 'approvals'] }));
  await event('two');
  await watchAll(db, [company.id]);
  expect((await titles()).sort()).toEqual(['Cobro vencido', 'Gasto autorizado']);
});
