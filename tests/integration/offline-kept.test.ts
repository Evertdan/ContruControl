import { IDBFactory, IDBKeyRange, IDBObjectStore } from 'fake-indexeddb';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as PULL } from '@/app/api/sync/pull/route';
import { POST as PUSH } from '@/app/api/sync/push/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { captureList, decideList, readList } from '@/lib/offline/attendance';
import { captureClosing, captureNote, readClosing } from '@/lib/offline/close-log';
import { captureLog, decideLog, readLog, type LogChange, type SavedLog } from '@/lib/offline/daily-logs';
import { listOwnExpenses, spentThatDay } from '@/lib/offline/expenses';
import { captureOrder, readOrder } from '@/lib/offline/orders';
import { capture, listQueue } from '@/lib/offline/queue';
import { listRecords } from '@/lib/offline/records';
import { LocalStore, type Account } from '@/lib/offline/store';
import { startSync, type SyncState } from '@/lib/offline/sync';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
/** `log` is the daily log of the project of each test, and `me`, who has the first phone. */
let [company, store, me, log] = [] as unknown as [Awaited<ReturnType<typeof createCompany>>, LocalStore, Account, { projectId: string; date: string; type: 'daily' }];
/** The signal goes after sending and before downloading. */
let isCut = false;
/** The answer of a delivery gets lost, or comes from a server that does not say what the phone had seen. */
let answers: 'whole' | 'lost' | 'old' = 'whole';
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  for (const [name, value] of Object.entries({ indexedDB: new IDBFactory(), IDBKeyRange, window: new EventTarget(), document: Object.assign(new EventTarget(), { visibilityState: 'visible' }) })) vi.stubGlobal(name, value);
  vi.stubEnv('DATABASE_URL', url);
  vi.stubGlobal('fetch', async (place: string, init?: RequestInit) => {
    if (isCut && place.startsWith('/api/sync/pull')) throw new TypeError('Failed to fetch');
    const answer = await (place === '/api/sync/push' ? PUSH : PULL)(new Request(`https://app.test${place}`, init));
    if (answers === 'whole' || place !== '/api/sync/push') return answer;
    if (answers === 'lost') throw new TypeError('Failed to fetch');
    return Response.json(JSON.parse((await answer.text()).replaceAll(',"is_seen":true', '')));
  });
});
beforeEach(async () => {
  [isCut, answers, company] = [false, 'whole', await createCompany(db)];
  log = { projectId: company.project, date, type: 'daily' };
  await enter(me = await signIn(company, 'resident', [company.project]));
});
afterAll(async () => { vi.unstubAllGlobals(); await db.$client.end(); });

async function enter(session: Account) {
  vi.mocked(currentIdentity).mockResolvedValue(session);
  store = await LocalStore.open(session);
}
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function add(table: string, fields: Record<string, unknown>) {
  const id = randomUUID();
  const all = Object.entries({ id, organization_id: company.id, created_by: 'user', ...fields });
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(all.map(([name]) => sql.identifier(name)), sql`, `)}) values (${sql.join(all.map(([, value]) => sql`${value}`), sql`, `)})`);
  return id;
}
async function hire(name: string) {
  const employee_id = await add('employees', { name, category: 'Albañil', daily_wage_cents: 40000 });
  await add('employee_projects', { employee_id, project_id: company.project, created_at: '2026-01-05' });
  return employee_id;
}
/** Opens the app until it has nothing else to send or to download, or the signal goes. */
const synchronize = () => new Promise<void>((resolve, reject) => {
  const syncing = startSync(store, (state: SyncState) => {
    if (state === 'syncing') return;
    syncing.stop();
    if (state === 'synced' || state === 'offline') resolve(); else reject(new Error(state));
  });
});
/** Sends what waits, and the signal goes before the download. */
async function deliver() {
  isCut = true;
  await synchronize();
  isCut = false;
  return listQueue(store);
}
/** Answers what went up. */
async function sendOnly() {
  const queue = await listQueue(store);
  expect(await deliver()).toEqual([]);
  return queue.map(({ payload }) => payload);
}
const send = async (change: LogChange) => { await captureLog(store, log, change); return sendOnly(); };
/** Another person downloads everything in their own phone, and what they capture goes up. */
async function elsewhere(work: () => Promise<unknown>, role: 'resident' | 'manager' = 'resident') {
  await enter(await signIn(company, role, [company.project]));
  await synchronize();
  await work();
  await sendOnly();
  await enter(me);
}
/** What waits goes up without a download, and the server asks this person to compare. Answers the capture. */
const clash = async () => { const queue = await deliver(); expect(queue).toMatchObject([{ state: 'conflict' }]); return queue[0]!.id; };
/** A download brings a change once no older transaction is open in the base. */
const download = (check: () => Promise<unknown>, expected: unknown) => expect.poll(async () => { await synchronize(); return check(); }, { timeout: 15_000 }).toEqual(expected);
const date = '2026-01-26';
const activity = (description: string, id = randomUUID()) => ({ id, kind: 'activity' as const, description, payload: { progress: '0.5', location: 'Eje A', result: 'advanced' } });

test('a new daily log stays on the screen, and its next change goes with the versions of the server', async () => {
  await synchronize();
  const first = activity('Colado de losa');
  await send({ weather: 'sunny', entries: [first] });
  expect(await readLog(store, log)).toMatchObject({ status: 'draft', weather: 'sunny', entries: [{ description: 'Colado de losa' }] });

  expect(await send({ weather: 'rainy', entries: [{ ...first, description: 'Colado de trabes' }, activity('Cimbra')] })).toMatchObject([{ version: 1, entries: [{ version: 1 }, { version: null }] }]);
  expect(await send({ removed: [first.id] })).toMatchObject([{ removed: [{ id: first.id, version: 2 }] }]);
  expect(await send({ workers_present: 5 })).toMatchObject([{ version: 2 }]);
  expect((await readLog(store, log)).entries.map(({ description }) => description)).toEqual(['Cimbra']);
  const [server] = await run(sql`select id, version from daily_logs`);
  await download(async () => (await listRecords<SavedLog>(store, 'daily_log')).map(({ id, version, entries }) => [id, version, entries.map((one) => one.description)]), [[server!.id, server!.version, ['Cimbra']]]);
});

test('a day closed and clarified here stays closed with its note', async () => {
  await synchronize();
  await send({ weather: 'sunny', entries: [activity('Colado de losa')] });
  await captureClosing(store, log);
  await captureNote(store, log, 'La olla llegó a las 11.');
  await sendOnly();
  const known = async () => [(await readLog(store, log)).status, (await readClosing(store, log)).notes.map(({ body, isPending }) => [body, isPending])];
  expect(await known()).toEqual(['closed', [['La olla llegó a las 11.', false]]]);
  await expect(captureLog(store, log, { entries: [activity('Otra')] })).rejects.toThrow('ya se cerró');
  await download(async () => (await listRecords<SavedLog>(store, 'daily_log')).map(({ status, folio, notes }) => [status, Boolean(folio), notes?.length]), [['closed', true, 1]]);
});

test('the marks of a list stay, and the download leaves one for each worker: the one of the server', async () => {
  const ids = [await hire('Ana'), await hire('Beto')];
  await synchronize();
  const marks = async () => (await readList(store, log)).map(({ name, entry }) => [name, entry?.day_fraction, entry?.version]);
  await captureList(store, log, ids.map((employee_id) => ({ employee_id, day_fraction: '1' })), 'Prueba.');
  await sendOnly();
  expect(await marks()).toEqual([['Ana', '1', 1], ['Beto', '1', 1]]);
  await captureList(store, log, [{ employee_id: ids[1]!, day_fraction: '0' }], 'Prueba.');
  expect(await sendOnly()).toMatchObject([{ entries: [{ version: 1 }] }]);
  expect(await marks()).toEqual([['Ana', '1', 1], ['Beto', '0', 2]]);
  const server = await run(sql`select id, version from attendance order by id`);
  await download(async () => (await listRecords<{ id: string; version: number }>(store, 'attendance')).map(({ id, version }) => ({ id, version })), server);
  expect(await marks()).toEqual([['Ana', '1', 1], ['Beto', '0', 2]]);
});

test('expenses stay in the list of who captured them, and say if they wait for approval', async () => {
  await synchronize();
  for (const [description, total_cents] of [['Clavos', 100_00], ['Varilla', 90_000_00]] as const) {
    await capture(store, 'transaction.create', { id: randomUUID(), type: 'expense', total_cents, has_invoice: false, category: 'materials', payment_method: 'cash', description, occurred_on: date, project_id: company.project });
  }
  await sendOnly();
  // Accepted a moment ago: they count as captured today, before and after the download.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format();
  const counted = async () => spentThatDay(await listOwnExpenses(store), company.project, '2026-01-02', today);
  expect(await counted()).toBe(90_100_00);
  const own = async () => (await listOwnExpenses(store)).map(({ description, status }) => [description, status]).sort();
  const expected = [['Clavos', 'approved'], ['Varilla', 'pending']];
  expect(await own()).toEqual(expected);
  await download(own, expected);
  expect(await counted()).toBe(90_100_00);
});

test('the expenses of today add up whatever their dates: the one that passes the limit waits, before and after the download', async () => {
  await synchronize();
  const spend = (description: string, total_cents: number, occurred_on: string) =>
    capture(store, 'transaction.create', { id: randomUUID(), type: 'expense', total_cents, has_invoice: false, category: 'materials', payment_method: 'cash', description, occurred_on, project_id: company.project });
  await spend('Arena', 1_500_00, '2026-01-11');
  await spend('Grava', 600_00, '2026-01-12');
  await sendOnly();
  const own = async () => (await listOwnExpenses(store)).map(({ description, status }) => [description, status]).sort();
  const two = [['Arena', 'approved'], ['Grava', 'pending']];
  expect(await own()).toEqual(two);
  await download(own, two);
  // What was downloaded counts on the day of the company, in whatever zone this runs.
  await spend('Piedra', 100_00, '2026-01-13');
  await sendOnly();
  const three = [...two, ['Piedra', 'pending']];
  expect(await own()).toEqual(three);
  await download(own, three);
});

test('a draft order stays as it was saved, and its next change goes with the version of the server', async () => {
  const supplier = await add('suppliers', { name: 'Materiales del Centro' });
  const product = await add('products', { supplier_id: supplier, name: 'Cemento', unit: 'bulto', current_price_cents: 185_00 });
  const location = (await run(sql`select id from inventory_locations where project_id = ${company.project}`))[0]!.id as string;
  const part = await add('budget_categories', { project_id: company.project, name: 'Cimentación' });
  await synchronize();
  const order = { id: randomUUID(), supplier_id: supplier, location_id: location, required_date: null, notes: null, items: [{ id: randomUUID(), product_id: product, budget_category_id: part, quantity: '5' }] };
  await captureOrder(store, order);
  await sendOnly();
  expect(await readOrder(store, order.id)).toEqual({ draft: order, state: 'saved' });
  await captureOrder(store, { ...order, notes: 'El lunes' });
  expect(await sendOnly()).toMatchObject([{ version: 1 }]);
  expect(await readOrder(store, order.id)).toMatchObject({ draft: { notes: 'El lunes' } });

  await elsewhere(() => captureOrder(store, { ...order, notes: 'El martes' }), 'manager');
  await captureOrder(store, { ...order, notes: 'El jueves' });
  await clash();
  expect(await run(sql`select notes, version from purchase_orders`)).toEqual([{ notes: 'El martes', version: 3 }]);
});

const general = async () => (await run(sql`select weather, workers_present from daily_logs`))[0];
test('a log that joined the one of another person does not write over what this phone never saw', async () => {
  await elsewhere(() => captureLog(store, log, { weather: 'sunny', workers_present: 12, entries: [activity('Cimbra')] }));
  await send({ weather: 'sunny', entries: [activity('Colado')] });
  expect(await readLog(store, log)).toMatchObject({ weather: 'sunny', entries: [{ description: 'Colado' }] });
  await captureLog(store, log, { workers_present: 3 });
  await clash();
  expect(await general()).toEqual({ weather: 'sunny', workers_present: 12 });
});

test.each(['the same weather as the other person', 'another weather, after comparing'])('a known log does not hide the people that somebody else changed: %s', async (what) => {
  await send({ weather: 'sunny', workers_present: 4 });
  await elsewhere(() => captureLog(store, log, { weather: 'rainy', workers_present: 12 }));
  const weather = what.startsWith('the same') ? 'rainy' : 'cloudy';
  await captureLog(store, log, { weather });
  if (weather === 'cloudy') await decideLog(store, await clash(), { weather: 'mine' });
  await sendOnly();
  expect(await readLog(store, log)).toMatchObject({ weather, workers_present: 4 });
  await captureLog(store, log, { workers_present: 5 });
  await clash();
  expect(await general()).toEqual({ weather, workers_present: 12 });
});

test('a lost answer says the same the second time, and without it the changes of one person still go up', async () => {
  await captureLog(store, log, { weather: 'sunny', workers_present: 4 });
  answers = 'lost';
  expect((await deliver()).map(({ state }) => state)).toEqual(['pending']);
  answers = 'whole';
  await sendOnly();
  expect(await send({ weather: 'rainy' })).toMatchObject([{ version: 1 }]);
  answers = 'old';
  expect(await send({ weather: 'cloudy' })).toMatchObject([{ version: 2 }]);
  expect(await send({ workers_present: 5 })).toMatchObject([{ version: 2 }]);
  expect(await general()).toEqual({ weather: 'cloudy', workers_present: 5 });
});

test('a list where the marks of another person were chosen does not write over their next change', async () => {
  const employee_id = await hire('Ana');
  await synchronize();
  const mark = (day_fraction: '0' | '0.5' | '1') => captureList(store, log, [{ employee_id, day_fraction }], 'Prueba.');
  await mark('1');
  await sendOnly();
  await elsewhere(() => mark('0.5'));
  await mark('0');
  await decideList(store, await clash(), { [employee_id]: 'theirs' });
  await sendOnly();
  await elsewhere(() => mark('0'));
  await mark('1');
  await clash();
  expect(await run(sql`select trim_scale(day_fraction)::text as day_fraction, version from attendance`)).toEqual([{ day_fraction: '0', version: 3 }]);
});

test('what the phone cannot write stays in the queue, and what it cannot read does not stop it', async () => {
  await synchronize();
  await captureLog(store, log, { weather: 'sunny' });
  const full = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (this: IDBObjectStore) { this.transaction.abort(); throw new DOMException('Full', 'QuotaExceededError'); });
  expect([(await deliver()).map(({ state }) => state), full.mock.contexts.map((one) => (one as IDBObjectStore).name)]).toEqual([['pending'], ['records']]);
  full.mockRestore();
  expect(await listRecords(store, 'daily_log')).toEqual([]);
  await sendOnly();
  const [kept] = await listRecords<SavedLog>(store, 'daily_log');
  await captureLog(store, log, { weather: 'rainy' });
  await store.write(['records'], async (stores) => void stores('records').put({ type: 'daily_log', id: kept!.id, project: company.project, record: { ...kept, entries: {} } }));
  await sendOnly();
  expect(await general()).toMatchObject({ weather: 'rainy' });
});
