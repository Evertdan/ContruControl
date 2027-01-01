import { randomUUID } from 'node:crypto';
import { globSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as COMPLETE } from '@/app/api/files/[id]/complete/route';
import { POST as UPLOAD } from '@/app/api/files/route';
import { POST as CREATE, GET as PROJECTS } from '@/app/api/projects/route';
import { GET as PLAN } from '@/app/api/settings/subscription/route';
import { POST as PUSH } from '@/app/api/sync/push/route';
import { accept } from '@/core/access/application/accept-invitation';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { newShareToken } from '@/lib/server/share-token';
import { createCompany, signIn } from './fixtures';
import { startStorage } from './storage';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let userId = '';
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
  await Promise.all(globSync('app/api/**/route.ts').map((file) => import(/* @vite-ignore */ `../../${file}`))); // loading them takes longer than asking them
}, 120_000);
beforeEach(async () => {
  company = await createCompany(db);
  const identity = await signIn(company, 'admin');
  userId = identity.userId;
  vi.mocked(currentIdentity).mockResolvedValue(identity);
  await run(sql`insert into subscriptions (id, organization_id, created_by, plan, status, trial_ends_at) values (${randomUUID()}, ${company.id}, 'system', 'trial', 'trialing', now() - interval '1 day')`);
});
afterAll(() => db.$client.end());

const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;

test('no route changes anything without a plan, and a new one is refused until it is reviewed here', async () => {
  // They change nothing of the company, or take what was captured before. The last ones have no person of the company.
  const open = ['invitations/[token]/accept', 'account/close', 'account/close/cancel', 'account/export', 'exports', 'notifications', 'notifications/[id]/read', 'notifications/read', 'push-subscriptions', 'push-subscriptions/[id]', 'reports', 'settings/notifications', 'settings/profile', 'settings/profile/photo', 'settings/profile/signature', 'settings/security/password', 'settings/security/sessions/[id]', 'settings/security/two-steps', 'settings/security/two-steps/recovery-codes', 'sync/push', 'files', 'files/[id]/complete', 'health', 'auth/[action]', 'organizations', 'organizations/[id]/enter', 'webhooks/billing', 'settings/subscription/checkout', 'settings/subscription/cancel', 'settings/subscription/change', 'settings/subscription/refresh'];
  const answers: Record<string, number> = {};
  for (const file of globSync('app/api/**/route.ts')) {
    const name = file.slice('app/api/'.length, -'/route.ts'.length);
    if (open.some((one) => name === one) || name.startsWith('public/')) continue;
    const route = (await import(/* @vite-ignore */ `../../${file}`)) as Record<string, Handler>;
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      if (!route[method]) continue;
      const params = Object.fromEntries([...name.matchAll(/\[(\w+)\]/g)].map(([, key]) => [key, randomUUID()]));
      answers[`${method} ${name}`] = (await route[method](new Request('https://app.test/?version=1', { method, body: '{}' }), { params: Promise.resolve(params) })).status;
    }
  }
  expect(Object.keys(answers).length).toBeGreaterThan(50);
  expect(Object.entries(answers).filter(([, status]) => status !== 402)).toEqual([]);
});

test('it can still read, and paying opens it again', async () => {
  const projects = async () => (await PROJECTS(new Request('https://app.test/'))).status;
  const plan = async () => (await PLAN(new Request('https://app.test/'))).json();
  expect([await projects(), (await plan()).status]).toEqual([200, 'read_only']);
  await run(sql`update subscriptions set status = 'active', plan = 'builder'`);
  expect((await plan()).status).toBe('active');
});

test('what a phone captured before is accepted, and what came later can go again after paying', async () => {
  const capture = (created_at: string) => ({ id: randomUUID(), type: 'quote.upsert', created_at, depends_on: [], payload: { id: randomUUID(), project_name: 'Casa sin red', advance_rate: '0', markup_rate: '0.25', items: [{ id: randomUUID(), name: 'Obra', unit: 'lote', quantity: '1', unit_cost_cents: 100 }] } });
  const push = async (...operations: object[]) => (await (await PUSH(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ device_id: 'phone', schema_version: 1, user_id: userId, organization_id: company.id, operations }) }))).json()).results;
  const [before, after] = [capture(new Date(Date.now() - 2 * 86_400_000).toISOString()), capture(new Date().toISOString())];
  expect(await push(before, after)).toMatchObject([{ status: 'applied' }, { status: 'rejected', error: { code: 'SUBSCRIPTION_READ_ONLY' } }]);
  // A month after the plan ended it is late for that, and it can also go again.
  await run(sql`update subscriptions set trial_ends_at = now() - interval '31 days'`);
  const late = capture(new Date(Date.now() - 40 * 86_400_000).toISOString());
  expect(await push(late)).toMatchObject([{ status: 'rejected', error: { code: 'SUBSCRIPTION_READ_ONLY' } }]);
  await run(sql`update subscriptions set status = 'active', plan = 'builder'`);
  expect(await push(after, late)).toMatchObject([{ status: 'applied' }, { status: 'applied' }]);
});

test('a photo taken before is accepted, one that was on its way finishes, and a new one waits', async () => {
  const files = await startStorage();
  for (const [name, value] of Object.entries(files.variables)) vi.stubEnv(name, value);
  const ask = async (id: string, captured_at?: string, project_id?: string) => (await UPLOAD(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id, name: 'foto.jpg', type: 'image/jpeg', size: 10, sha256: 'a'.repeat(64), captured_at, project_id }) }))).status;
  const [before, started, linked] = [new Date(Date.now() - 2 * 86_400_000).toISOString(), randomUUID(), randomUUID()];
  expect([await ask(randomUUID(), before), await ask(randomUUID(), new Date().toISOString()), await ask(randomUUID())]).toEqual([200, 402, 402]);
  await run(sql`update subscriptions set trial_ends_at = now() - interval '31 days'`);
  expect(await ask(randomUUID(), new Date(Date.now() - 40 * 86_400_000).toISOString())).toBe(402);
  await run(sql`update subscriptions set status = 'active', plan = 'builder'`);
  expect([await ask(started), await ask(linked, undefined, company.project)]).toEqual([200, 200]);
  await run(sql`update subscriptions set status = 'read_only'`);
  expect([await ask(started), await ask(linked, undefined, company.project)]).toEqual([200, 200]);
  // It was on its way, but adding it now to a project is a new change.
  expect(await ask(started, undefined, company.project)).toBe(402);
  files.stop();
});

test('once the erasing of the company began nothing new enters, whenever it was captured, and it can still be read', async () => {
  const files = await startStorage();
  for (const [name, value] of Object.entries(files.variables)) vi.stubEnv(name, value);
  await run(sql`update subscriptions set status = 'active', plan = 'builder'`);
  const before = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const post = (body: object) => new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) });
  const photo = { id: randomUUID(), name: 'foto.jpg', type: 'image/jpeg', size: 10, sha256: 'a'.repeat(64), captured_at: before };
  expect((await UPLOAD(post(photo))).status).toBe(200);
  const [guest, { token, hash }] = [randomUUID(), newShareToken(company.id)];
  await db.execute(sql`insert into auth_users (id, name, email, email_verified, phone, terms_version, terms_accepted_at) values (${guest}, 'Invitada', ${`${guest}@ejemplo.test`}, true, '7715550100', '1', now())`);
  await run(sql`insert into team_members (id, organization_id, created_by, email, role, status, invitation_hash, invitation_expires_at) values (${randomUUID()}, ${company.id}, 'user', ${`${guest}@ejemplo.test`}, 'resident', 'pending', ${hash}, now() + interval '1 day')`);
  // Only the owner of the tables can move the date.
  const owner = createDatabase(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  await owner.execute(sql`update organizations set closure_requested_at = now() - interval '31 days', closure_requested_by = ${userId}, erasure_started_at = now() where id = ${company.id}`);
  await owner.$client.end();

  const created = await CREATE(post({}));
  expect([created.status, (await created.json()).error]).toEqual([402, expect.objectContaining({ code: 'SUBSCRIPTION_READ_ONLY', message: 'El borrado de los datos de esta empresa ya empezó. Ya no se puede agregar ni cambiar nada.' })]);
  const answers = [await UPLOAD(post({ ...photo, id: randomUUID() })), await UPLOAD(post(photo)), await COMPLETE(post({}), { params: Promise.resolve({ id: photo.id }) })];
  expect(answers.map(({ status }) => status)).toEqual([402, 402, 402]);
  const operation = { id: randomUUID(), type: 'quote.upsert', created_at: before, depends_on: [], payload: { id: randomUUID(), project_name: 'Casa', advance_rate: '0', markup_rate: '0.25', items: [] } };
  const pushed = await PUSH(post({ device_id: 'phone', schema_version: 1, user_id: userId, organization_id: company.id, operations: [operation] }));
  expect((await pushed.json()).results).toMatchObject([{ status: 'rejected', error: { code: 'SUBSCRIPTION_READ_ONLY' } }]);
  expect(await accept({ userId: guest, organizationId: null }, token, db).then(() => 'joined', (error) => error.code)).toBe('NOT_FOUND');
  expect((await PROJECTS(new Request('https://app.test/'))).status).toBe(200);
  files.stop();
});
