import { randomBytes, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { DELETE } from '@/app/api/push-subscriptions/[id]/route';
import { POST } from '@/app/api/push-subscriptions/route';
import { sendNoticeMail } from '@/core/notifications/application/mail';
import { sendPush } from '@/core/notifications/application/push';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { notify, saveWatched } from '@/db/notifications';
import type { Tasks } from '@/db/tasks';
import type { PushMessage } from '@/lib/server/push';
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

const enter = async () => {
  const identity = await signIn(company, 'admin');
  userId = identity.userId;
  vi.mocked(currentIdentity).mockResolvedValue(identity);
};
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const browser = (name = randomBytes(8).toString('hex')) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, expirationTime: null, keys: { p256dh: randomBytes(65).toString('base64url'), auth: randomBytes(16).toString('base64url') } });
async function add(body: unknown) {
  const answer = await POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) }));
  return { status: answer.status, body: await answer.json() };
}
const remove = async (id: string) => (await DELETE(new Request('https://app.test/', { method: 'DELETE' }), { params: Promise.resolve({ id }) })).status;
const devices = (user = userId) => run(sql`select id, endpoint from push_subscriptions where user_id = ${user}`);
const tell = (title: string, period = title) => company.run((tx) => notify(tx, { organizationId: company.id, userId, type: 'approvals', severity: 'info', title, body: 'Renta', entityType: 'expense', entityId: company.project, period }));
const tasks = async () => (await run(sql`select data from pgboss.job where name = 'notification.push' and data ->> 'userId' = ${userId} order by created_on`)).map(({ data }) => data as Tasks['notification.push']);
/** What the phone of this task receives. */
async function deliver(task: Tasks['notification.push']) {
  const got: PushMessage[] = [];
  await sendPush(task, db, async (_, message) => { got.push(message); return 'sent'; });
  return got;
}

test('a phone is added once, moves with who uses it, and only its owner removes it', async () => {
  const phone = browser();
  const { status, body } = await add(phone);
  expect(status).toBe(201);
  expect((await add(phone)).body.id).toBe(body.id);
  expect(await devices()).toHaveLength(1);
  const first = userId;
  await enter();
  await remove(body.id);
  expect(await devices(first)).toHaveLength(1);
  const moved = (await add(phone)).body.id;
  expect(moved).not.toBe(body.id);
  expect([await devices(first), await devices()]).toEqual([[], [{ id: moved, endpoint: phone.endpoint }]]);
  expect([await remove(moved), await remove(moved), await remove('otro')]).toEqual([204, 204, 404]);
  expect(await devices()).toEqual([]);
});

test('an address that is not of a browser service, or keys of another size, are refused', async () => {
  const phone = browser();
  for (const wrong of [{ ...phone, endpoint: 'https://localhost/a' }, { ...phone, keys: { ...phone.keys, auth: 'YQ' } }, { endpoint: phone.endpoint }, {}]) expect((await add(wrong)).status).toBe(422);
  expect(await devices()).toEqual([]);
});

test('a notice asks for one sound, and only if there is a phone', async () => {
  await tell('Sin teléfono');
  expect(await tasks()).toEqual([]);
  await add(browser());
  await tell('Gasto autorizado');
  await tell('Gasto autorizado');
  const all = await tasks();
  expect(all).toHaveLength(1);
  expect(await deliver(all[0]!)).toEqual([{ id: all[0]!.noticeIds[0], title: 'Gasto autorizado', body: 'Renta' }]);
});

test('several are one message, without the ones already read', async () => {
  await add(browser());
  for (const title of ['Uno', 'Dos', 'Tres']) await tell(title);
  const all = await tasks();
  const task = { ...all[0]!, noticeIds: all.flatMap(({ noticeIds }) => noticeIds) };
  expect(await deliver(task)).toMatchObject([{ title: '3 avisos nuevos' }]);
  await run(sql`update notifications set read_at = now() where title <> 'Dos'`);
  expect(await deliver(task)).toMatchObject([{ title: 'Dos' }]);
  await run(sql`update notifications set resolved_at = now()`);
  expect(await deliver(task)).toEqual([]);
});

test('each phone has its own task: one that is gone is forgotten, and one that fails stays', async () => {
  const [gone, broken] = [browser(), browser()];
  for (const phone of [gone, broken]) await add(phone);
  await tell('Gasto autorizado');
  const all = await tasks();
  expect(new Set(all.map(({ deviceId }) => deviceId)).size).toBe(2);
  const results = await Promise.allSettled(all.map((task) => sendPush(task, db, async ({ endpoint }) => { if (endpoint === gone.endpoint) return 'gone'; throw new Error('503'); })));
  expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  expect((await devices()).map(({ endpoint }) => endpoint)).toEqual([broken.endpoint]);
});

test('what is watched rings when it is new or starts again, and not when only its text changes', async () => {
  await add(browser());
  const watch = (all: { title: string }[]) => company.run((tx) => saveWatched(tx, { organizationId: company.id, userId }, all.map(({ title }) => ({ type: 'approvals', severity: 'warning', title, body: '', entityType: 'expense', entityId: company.project, period: 'pending' }))));
  const rings: number[] = [];
  for (const all of [[{ title: 'Uno' }], [{ title: 'Uno' }], [{ title: 'Otro texto' }], [], [{ title: 'Uno' }]]) { await watch(all); rings.push((await tasks()).length); }
  expect(rings).toEqual([1, 1, 1, 1, 2]);
});

test('a person keeps their ten latest phones', async () => {
  for (let i = 0; i < 11; i += 1) await add(browser(`${userId}-${i}`));
  const names = (await devices()).map(({ endpoint }) => (endpoint as string).split('-').at(-1));
  expect([names.length, names.includes('0'), names.includes('10')]).toEqual([10, false, true]);
});

test('a phone where nobody entered for 30 days is silent, until the person enters again', async () => {
  const session = randomUUID();
  await db.execute(sql`insert into auth_users (id, name, email, email_verified, phone, terms_version, terms_accepted_at) values (${userId}, 'Persona ficticia', ${`${userId}@ejemplo.test`}, true, '7715550100', '2026-12', now())`);
  await db.execute(sql`insert into auth_sessions (id, user_id, token, expires_at) values (${session}, ${userId}, ${session}, now() + interval '7 days')`);
  const { body: { id } } = await add(browser());
  await db.execute(sql`update push_subscriptions set session_id = ${session} where id = ${id}`);
  const entered = (days: string) => db.execute(sql`update auth_sessions set created_at = now() - ${days}::interval, expires_at = now() - ${days}::interval + interval '7 days' where id = ${session}`);
  // The session ended weeks ago, and the phone still rings.
  await entered('29 days 23 hours');
  await tell('Gasto autorizado');
  const [task] = await tasks();
  expect(await deliver(task!)).toHaveLength(1);
  // Neither what was waiting nor what comes after.
  await entered('30 days');
  expect(await deliver(task!)).toEqual([]);
  await tell('Otro gasto');
  expect(await tasks()).toHaveLength(1);
  await entered('0 days');
  expect(await deliver(task!)).toHaveLength(1);
});

test('nothing rings for who turned it off or no longer works here', async () => {
  await add(browser());
  await tell('Gasto autorizado');
  const [task] = await tasks();
  await run(sql`insert into user_settings (user_id, name, push_notifications) values (${userId}, 'Persona ficticia', false)`);
  expect(await deliver(task!)).toEqual([]);
  await run(sql`update user_settings set push_notifications = true where user_id = ${userId}`);
  expect(await deliver(task!)).toHaveLength(1);
  await run(sql`update team_members set status = 'revoked' where user_id = ${userId}`);
  expect(await deliver(task!)).toEqual([]);
});

test('the unread ones are written in one email, unless the person does not want it or has left', async () => {
  vi.stubEnv('APP_URL', 'https://app.test');
  for (const title of ['Uno', 'Dos', 'Tres']) await tell(title);
  const all = (await run(sql`select data from pgboss.job where name = 'notification.mail' and data ->> 'userId' = ${userId} order by created_on`)).map(({ data }) => data as Tasks['notification.mail']);
  expect(all).toHaveLength(3);
  const task = { ...all[0]!, noticeIds: all.flatMap(({ noticeIds }) => noticeIds) };
  const written = async () => {
    const got: { to: string; subject: string; text: string }[] = [];
    await sendNoticeMail(task, db, async (mail) => { got.push(mail); });
    return got;
  };
  await run(sql`update notifications set read_at = now() where title = 'Uno'`);
  const [{ to, subject, text }] = (await written()) as [{ to: string; subject: string; text: string }];
  expect(to).toBe((await run(sql`select email from team_members where user_id = ${userId}`))[0]!.email);
  expect(subject).toMatch(/^2 avisos nuevos · /);
  expect(text).toContain('Dos\nRenta');
  expect(text).not.toContain('Uno');
  expect(text).toContain('https://app.test/avisos');
  await run(sql`insert into user_settings (user_id, name, email_notifications) values (${userId}, 'Persona ficticia', false)`);
  expect(await written()).toEqual([]);
  await tell('Cuatro');
  expect(await run(sql`select 1 from pgboss.job where name = 'notification.mail' and data ->> 'userId' = ${userId}`)).toHaveLength(3);
  await run(sql`update user_settings set email_notifications = true where user_id = ${userId}`);
  expect(await written()).toHaveLength(1);
  await run(sql`update team_members set status = 'revoked' where user_id = ${userId}`);
  expect(await written()).toEqual([]);
});
