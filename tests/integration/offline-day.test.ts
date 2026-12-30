import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as COMPLETE } from '@/app/api/files/[id]/complete/route';
import { POST as UPLOAD } from '@/app/api/files/route';
import { GET as SUMMARY } from '@/app/api/projects/[id]/summary/route';
import { GET as PULL } from '@/app/api/sync/pull/route';
import { POST as PUSH } from '@/app/api/sync/push/route';
import { POST as DECIDE } from '@/app/api/transactions/[id]/decide/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { captureList, everybodyFull, readList } from '@/lib/offline/attendance';
import { captureClosing } from '@/lib/offline/close-log';
import { addLogPhotos, captureLog, readLog, type SavedLog } from '@/lib/offline/daily-logs';
import { listPhotos, type Prepared } from '@/lib/offline/photos';
import { capture, listQueue } from '@/lib/offline/queue';
import { listRecords } from '@/lib/offline/records';
import { LocalStore } from '@/lib/offline/store';
import { startSync, type SyncState } from '@/lib/offline/sync';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';
import { startStorage } from './storage';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
const realFetch = globalThis.fetch;
let files: Awaited<ReturnType<typeof startStorage>>;
let company: Awaited<ReturnType<typeof createCompany>>;
let store: LocalStore;
/** 'airplane' reaches nothing. In 'weak', the server does the work and the first answer to each different request is lost. */
let signal: 'airplane' | 'weak' | 'good' = 'good';
let lost: Set<string>;

beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  files = await startStorage();
  for (const [name, value] of Object.entries({ DATABASE_URL: url, ...files.variables })) vi.stubEnv(name, value);
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  vi.stubGlobal('fetch', phoneFetch);
});
beforeEach(async () => {
  [signal, lost, company] = ['good', new Set(), await createCompany(db)];
});
afterAll(async () => { files?.stop(); vi.unstubAllGlobals(); await db.$client.end(); });

/** The network of the phone, with the real server behind it. */
async function phoneFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const place = String(input);
  if (!place.startsWith('/api/')) return realFetch(input, init);
  if (signal === 'airplane') throw new TypeError('Failed to fetch');
  const request = new Request(`https://app.test${place}`, init);
  const id = /^\/api\/files\/([^/]+)\/complete$/.exec(place)?.[1];
  const answer = await (id ? COMPLETE(request, { params: Promise.resolve({ id }) }) : place.startsWith('/api/sync/pull') ? PULL(request) : place === '/api/sync/push' ? PUSH(request) : UPLOAD(request));
  const asked = `${place} ${init?.body ?? ''}`;
  if (signal === 'weak' && !lost.has(asked)) { lost.add(asked); throw new TypeError('Failed to fetch'); }
  return answer;
}

const run = async <T>(query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows as T[];
async function as(role: Role) {
  const session = await signIn(company, role, [company.project]);
  vi.mocked(currentIdentity).mockResolvedValue(session);
  return session.userId;
}
/** A phone downloads a change when no older transaction is open in the base. The ones of other tests are: it waits for them. */
async function settled() {
  const [{ last }] = await run<{ last: string }>(sql`select pg_snapshot_xmax(pg_current_snapshot())::text as last`) as [{ last: string }];
  await expect.poll(async () => (await run<{ done: boolean }>(sql`select pg_snapshot_xmin(pg_current_snapshot()) >= ${last}::xid8 as done`))[0]!.done, { timeout: 15_000 }).toBe(true);
}
/** Opens the app until it has nothing else to send or to download. */
async function synchronize() {
  await settled();
  await new Promise<void>((resolve, reject) => {
    const limit = setTimeout(() => reject(new Error('It never finished')), 25_000);
    const said = (state: SyncState) => {
      if (state === 'offline') return void setTimeout(syncing.now, 0); // the person does not wait
      if (state === 'syncing') return;
      clearTimeout(limit);
      syncing.stop();
      if (state === 'synced') resolve(); else reject(new Error(state));
    };
    const syncing = startSync(store, said);
  });
}
const worker = async (name: string, status = 'active') => {
  const id = randomUUID();
  await run(sql`insert into employees (id, organization_id, created_by, name, category, daily_wage_cents, status) values (${id}, ${company.id}, 'user', ${name}, 'Albañil', 40000, ${status})`);
  await run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id, created_at) values (${randomUUID()}, ${company.id}, 'user', ${id}, ${company.project}, '2026-01-05')`);
  return id;
};
const picture = async (color: string): Promise<Prepared> => {
  const bytes = await sharp({ create: { width: 60, height: 40, channels: 3, background: color } }).jpeg().toBuffer();
  return { name: `${color}.jpg`, type: 'image/jpeg', bytes: new Uint8Array(bytes).buffer };
};

test.each(['good', 'weak'] as const)('a whole day in airplane mode arrives once with a %s signal, up to the money of the project', async (later) => {
  const names = ['Ana', 'Beto', 'José', 'Tomás'];
  for (const name of names) await worker(name);
  const resident = await as('resident');
  store = await LocalStore.open({ userId: resident, organizationId: company.id });
  await synchronize();
  const [{ day }] = await run<{ day: string }>(sql`select (now() at time zone timezone)::date::text as day from organizations where id = ${company.id}`) as [{ day: string }];
  const [list, log] = [{ projectId: company.project, date: day }, { projectId: company.project, date: day, type: 'daily' as const }];

  signal = 'airplane';
  const crew = await readList(store, list);
  expect(crew.map(({ name }) => name)).toEqual(names);
  await captureList(store, list, everybodyFull(crew));
  // A correction at noon, before anything went up.
  await captureList(store, list, everybodyFull(crew).map((one) => (one.employee_id === crew[3]!.employee_id ? { ...one, day_fraction: '0' } : one)));
  const spent = [1_200_00, 350_00, 80_00, 24_350_00];
  for (const [i, total_cents] of spent.entries()) {
    await capture(store, 'transaction.create', { id: randomUUID(), type: 'expense', total_cents, has_invoice: false, category: 'materials', payment_method: 'cash', description: `Compra ${i}`, occurred_on: day, project_id: company.project }, [], i === 0 ? [await picture('orange')] : []);
  }
  await captureLog(store, log, { weather: 'sunny', workers_present: 3, entries: [{ id: randomUUID(), kind: 'activity', description: 'Colado de losa', payload: { progress: '0.5', location: 'Zona A', result: 'advanced' } }] });
  await captureLog(store, log, { entries: [{ id: randomUUID(), kind: 'decision', description: 'Se cambió de proveedor.', payload: {} }] });
  await addLogPhotos(store, log, [await picture('navy'), await picture('gray')]);
  await captureClosing(store, log);
  // The app was closed and opened again: what was captured is still there.
  store.close();
  store = await LocalStore.open(store.account);
  expect((await readLog(store, log)).entries).toHaveLength(2);
  expect([(await listQueue(store)).length, (await listPhotos(store)).length]).toEqual([7, 3]);
  expect(await run(sql`select 1 from transactions`)).toEqual([]);

  signal = later;
  await synchronize();
  await synchronize();
  expect(lost.size > 0).toBe(later === 'weak');
  expect([await listQueue(store), await listPhotos(store)]).toEqual([[], []]);
  const [count] = await run(sql`select (select count(*)::int from transactions) as expenses, (select count(*)::int from attendance) as days, (select sum(day_fraction)::float8 from attendance) as worked, (select count(*)::int from daily_logs) as logs,
    (select count(*)::int from daily_log_entries) as entries, (select count(*)::int from files where status = 'ready') as photos, (select count(*)::int from file_links) as links, (select sum(total_cents)::float8 from transactions) as total`);
  expect(count).toEqual({ expenses: 4, days: 4, worked: 3, logs: 1, entries: 2, photos: 3, links: 3, total: spent.reduce((sum, one) => sum + one, 0) });
  expect((await listRecords<SavedLog>(store, 'daily_log')).map(({ status, folio, photos }) => [status, /^BIT-/.test(folio ?? ''), photos?.length])).toEqual([['closed', true, 2]]);

  // The big one waits for somebody to approve it, and only then it is money of the project.
  await as('admin');
  const summary = async () => (await SUMMARY(new Request('https://app.test/'), { params: Promise.resolve({ id: company.project }) })).json();
  const small = 1_630_00;
  expect(await summary()).toMatchObject({ spent_cents: small, pending_expenses: { count: 1, total_cents: 24_350_00 } });
  const [big] = await run<{ id: string; version: number }>(sql`select id, version from transactions where status = 'pending'`);
  const answer = await DECIDE(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ decision: 'approved', version: big!.version }) }), { params: Promise.resolve({ id: big!.id }) });
  expect(answer.status).toBe(200);
  expect(await summary()).toMatchObject({ spent_cents: small + 24_350_00, cash: { out_cents: small + 24_350_00 }, pending_expenses: { count: 0 } });

  vi.mocked(currentIdentity).mockResolvedValue({ userId: resident, organizationId: company.id });
  await synchronize();
  expect((await listRecords<{ status: string }>(store, 'expense')).map(({ status }) => status)).toEqual(['approved', 'approved', 'approved', 'approved']);
  store.close();
});

test('a log captured before the list of the day closes with the people that the phone showed', async () => {
  for (const name of ['Ana', 'Beto']) await worker(name);
  await worker('Carla', 'unavailable'); // one touch does not mark her
  store = await LocalStore.open({ userId: await as('resident'), organizationId: company.id });
  await synchronize();
  const [{ day }] = await run<{ day: string }>(sql`select (now() at time zone timezone)::date::text as day from organizations where id = ${company.id}`) as [{ day: string }];
  const [list, log] = [{ projectId: company.project, date: day }, { projectId: company.project, date: day, type: 'daily' as const }];
  signal = 'airplane';
  await captureLog(store, log, { weather: 'sunny', entries: [{ id: randomUUID(), kind: 'activity', description: 'Colado de losa', payload: { progress: '0.5', location: 'Zona A', result: 'advanced' } }] });
  await captureList(store, list, everybodyFull(await readList(store, list)));
  expect((await readLog(store, log)).present).toBe(2);
  await captureClosing(store, log);
  signal = 'good';
  await synchronize();
  expect(await run(sql`select status, workers_present from daily_logs`)).toEqual([{ status: 'closed', workers_present: 2 }]);
  await synchronize();
  expect((await listRecords<SavedLog>(store, 'daily_log')).map(({ status, workers_present }) => [status, workers_present])).toEqual([['closed', 2]]);
});
