import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as PULL } from '@/app/api/sync/pull/route';
import { POST as PUSH } from '@/app/api/sync/push/route';
import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getEquipment } from '@/core/equipment/application/equipment';
import { requestUpload } from '@/core/files/application/files';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { captureFailure, captureUse, readFleet, type Report } from '@/lib/offline/equipment';
import { listWaiting, sendToItsProject } from '@/lib/offline/pending';
import { listPhotos } from '@/lib/offline/photos';
import { listQueue } from '@/lib/offline/queue';
import { LocalStore } from '@/lib/offline/store';
import { startSync, type SyncState } from '@/lib/offline/sync';
import type { Storage } from '@/lib/server/storage';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let [company, store, digger] = [] as unknown as [Awaited<ReturnType<typeof createCompany>>, LocalStore, string];
/** The server saves what it gets, and its next answer is lost. */
let loses = false;
/** The failures whose photo went up. */
let sent: string[] = [];
/** The signal goes after sending and before downloading. */
let isCut = false;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  for (const [name, value] of Object.entries({ indexedDB: new IDBFactory(), IDBKeyRange, window: new EventTarget(), document: Object.assign(new EventTarget(), { visibilityState: 'visible' }) })) vi.stubGlobal(name, value);
  vi.stubEnv('DATABASE_URL', url);
  vi.stubGlobal('fetch', async (place: string, init?: RequestInit) => {
    if (place === '/api/files') sent.push(JSON.parse(init!.body as string).equipment_event_id);
    if (isCut && place.startsWith('/api/sync/pull')) throw new TypeError('Failed to fetch');
    if (place.startsWith('/api/files')) return Response.json({});
    const answer = await (place === '/api/sync/push' ? PUSH : PULL)(new Request(`https://app.test${place}`, init));
    if (place === '/api/sync/push' && loses) { loses = false; throw new TypeError('Failed to fetch'); }
    return answer;
  });
});
beforeEach(async () => {
  company = await createCompany(db);
  sent = [];
  digger = await add('equipment', { name: 'Retroexcavadora CAT 320', kind: 'machinery', ownership: 'owned', monthly_cost_cents: 1, monthly_hours: 160, maintenance_interval: 250, meter_unit: 'hours', meter_value: '2500', project_id: company.project });
  const session = await signIn(company, 'resident', [company.project]);
  vi.mocked(currentIdentity).mockResolvedValue(session);
  store = await LocalStore.open({ userId: session.userId, organizationId: company.id });
  await synchronize();
});
afterAll(async () => { vi.unstubAllGlobals(); await db.$client.end(); });

const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function add(table: string, fields: Record<string, unknown>) {
  const id = randomUUID();
  const all = Object.entries({ id, organization_id: company.id, created_by: 'user', ...fields });
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(all.map(([name]) => sql.identifier(name)), sql`, `)}) values (${sql.join(all.map(([, value]) => sql`${value}`), sql`, `)})`);
  return id;
}
/** Opens the app until it has nothing else to send or to download, or the signal goes. */
const synchronize = () => new Promise<void>((resolve, reject) => {
  const syncing = startSync(store, (state: SyncState) => {
    if (state === 'syncing') return;
    syncing.stop();
    if (state === 'synced' || state === 'offline') resolve(); else reject(new Error(state));
  });
});
const leak = (more = {}): Report => ({ equipment_id: digger, failure_type: 'hydraulic', severity: 'critical', description: 'Fuga de aceite', occurred_on: '2026-01-26', ...more });
const photo = { name: 'fuga.jpg', type: 'image/jpeg' as const, bytes: new ArrayBuffer(10) };
/** What the phone says of the machine. */
async function known() {
  const { equipment, waiting } = await readFleet(store);
  return { machines: equipment.map(({ status, failures }) => [status, failures.map(({ description }) => description)]), waiting: waiting.map(({ state }) => state) };
}
/** The event that an operation will leave in the server. */
const eventOf = async (operation: string) => (await readFleet(store)).waiting.find(({ id }) => id === operation)!.payload.id;
const events = () => run(sql`select id, severity, project_id from equipment_events`);

test('a failure reported without a signal arrives once, stops the machine from the start, and its photo goes after it', async () => {
  expect(await known()).toEqual({ machines: [['active', []]], waiting: [] });
  expect(JSON.stringify(await readFleet(store))).not.toContain('cost');
  const id = await eventOf(await captureFailure(store, leak(), [photo]));
  expect(await known()).toEqual({ machines: [['failure', ['Fuga de aceite']]], waiting: ['pending'] });
  loses = true;
  await synchronize();
  isCut = true;
  await synchronize();
  isCut = false;
  expect(await known()).toEqual({ machines: [['failure', ['Fuga de aceite']]], waiting: [] });
  await synchronize(); // the photo goes last, once the download ends
  expect([await events(), await listQueue(store), sent]).toEqual([[{ id, severity: 'critical', project_id: company.project }], [], [id]]);
});

test('a minor one leaves it working, and one of a machine that is no longer here is refused with its reason', async () => {
  await captureFailure(store, leak({ severity: 'minor', description: 'Foco fundido' }));
  expect((await known()).machines).toEqual([['active', ['Foco fundido']]]);
  await synchronize();
  await captureFailure(store, leak(), [photo]);
  await run(sql`update equipment set project_id = null where id = ${digger}`);
  isCut = true;
  await synchronize();
  isCut = false;
  expect(await known()).toEqual({ machines: [['active', ['Foco fundido']]], waiting: ['rejected'] });
  expect([(await events()).length, (await listPhotos(store)).length, sent]).toEqual([1, 1, []]);
});

test('the photo of a failure is added by whoever reported it, and seen by whoever sees the machine', async () => {
  const id = await eventOf(await captureFailure(store, leak()));
  await synchronize();
  const storage = { uploadLink: async () => 'https://storage.test/upload' } as unknown as Storage;
  const person = async (role: Role, projects: string[]) => getAuthContext(await signIn(company, role, projects));
  const upload = async (one: Awaited<ReturnType<typeof person>>) => {
    const file = randomUUID();
    await requestUpload({ db, storage }, one, { id: file, name: 'fuga.jpg', type: 'image/jpeg', size: 10, sha256: 'a'.repeat(64), equipment_event_id: id });
    return file;
  };
  const file = await upload(await getAuthContext((await currentIdentity())!));
  await expect(upload(await person('resident', []))).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(upload(await person('accountant', []))).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect((await getEquipment(await person('manager', [company.project]), digger, db)).failures).toMatchObject([{ id, photos: [{ id: file, status: 'pending' }] }]);
});

test('hours of work without a signal arrive once, and the meter never goes back', async () => {
  const shift = { equipment_id: digger, meter_start: '2500', meter_value: '2508', occurred_on: '2026-01-26' };
  const id = await eventOf(await captureUse(store, shift, [photo]));
  // The project of that day, even if the machine moves before this is sent.
  expect((await readFleet(store)).waiting[0]!.payload).toMatchObject({ project_id: company.project });
  await expect(captureUse(store, { ...shift, meter_start: '2507.5', meter_value: '2510' })).rejects.toThrow('The meter already showed 2508');
  await captureUse(store, { ...shift, meter_start: '2508', meter_value: '2510' });
  loses = true;
  await synchronize();
  isCut = true;
  await synchronize();
  isCut = false;
  const meter = async () => (await readFleet(store)).equipment[0]!.meter_value;
  expect(await meter()).toBe('2510');
  await synchronize(); // the photo goes last, once the download ends
  expect([await meter(), sent]).toEqual(['2510', [id]]);
  // Somebody else moved it on without this phone knowing.
  await run(sql`update equipment set meter_value = 2520 where id = ${digger}`);
  await captureUse(store, { ...shift, meter_start: '2510', meter_value: '2515' });
  isCut = true;
  await synchronize();
  isCut = false;
  expect((await readFleet(store)).waiting).toMatchObject([{ state: 'rejected', error: { fields: { meter_start: 'El contador ya marcaba 2,520 h.' } } }]);
  expect([await meter(), await run(sql`select sum(hours)::float8 as hours from equipment_events`)]).toEqual(['2510', [{ hours: 10 }]]);
});

test('hours captured without a project are refused with their reason, stay in the phone, and go to the project of the machine', async () => {
  const id = await eventOf(await captureUse(store, { equipment_id: digger, meter_start: '2500', meter_value: '2508', occurred_on: '2026-01-26', project_id: null }, [photo]));
  isCut = true;
  await synchronize();
  isCut = false;
  const [refused] = (await listWaiting(store)).items;
  expect(refused).toMatchObject({ problem: 'Este equipo está asignado a una obra. Solo un Admin registra su uso sin obra.', operation: { state: 'rejected', error: { fields: { project_id: expect.any(String) } } } });
  expect([await events(), (await listPhotos(store)).length]).toEqual([[], 1]);
  await sendToItsProject(store, refused!);
  await synchronize();
  expect([await events(), await listQueue(store)]).toEqual([[{ id, severity: null, project_id: company.project }], []]);
});
