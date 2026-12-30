import { expect, test, type Page } from '@playwright/test';
import type { RecordChange } from '@/core/sync/domain/protocol';
import type * as Closing from '@/lib/offline/close-log';
import type * as Logs from '@/lib/offline/daily-logs';
import type * as Photos from '@/lib/offline/photos';
import type * as Queue from '@/lib/offline/queue';
import type * as Records from '@/lib/offline/records';
import type * as Store from '@/lib/offline/store';
import type * as Sync from '@/lib/offline/sync';
import { openPhone } from './offline';

declare const offline: typeof Closing & typeof Logs & typeof Photos & typeof Queue & typeof Records & typeof Store & typeof Sync;
const who = { userId: 'ana', organizationId: 'one' };
const log: Logs.LogOf = { projectId: 'casa', date: '2026-01-26', type: 'daily' };
const activity = (id: string, description: string) => ({ id, kind: 'activity' as const, description, payload: { progress: '0.5', location: 'Zona A', result: 'advanced' as const } });
const saved = { id: 'log', version: 3, project_id: 'casa', type: 'daily', log_date: '2026-01-26', weather: 'rain', workers_present: 6, status: 'draft', entries: [{ ...activity('a', 'Colado'), version: 1, author: 'Luis' }], photos: [], notes: [] };
const closed = { ...saved, status: 'closed', closer: 'Luis', notes: [{ id: 'n1', body: 'Llegó a las 11:30.', author: 'Luis', created_at: '2026-01-27T14:10:00Z' }] };

/** Runs one step in the phone and answers its problem, if any. */
const step = (page: Page, name: 'save' | 'close' | 'note' | 'photo' | 'forget' | 'asNote', value?: object | string) => page.evaluate(async ([account, one, what, input]) => {
  const store = await offline.LocalStore.open(account);
  const first = async () => (await offline.listQueue(store))[0]!;
  const steps = {
    save: () => offline.captureLog(store, one, input as Logs.LogChange),
    close: () => offline.captureClosing(store, one),
    note: () => offline.captureNote(store, one, input as string),
    photo: () => offline.addLogPhotos(store, one, [{ name: 'obra.jpg', type: 'image/jpeg', bytes: new ArrayBuffer(8) }]),
    forget: async () => offline.discard(store, (await offline.listQueue(store)).find(({ type }) => type === input)!.id),
    asNote: async () => offline.sendAsNote(store, (await first()).id, offline.suggestNote(await first())),
  };
  const problem = await steps[what]().then(() => null, (error) => error.message as string);
  store.close();
  return problem;
}, [who, log, name, value] as const);
const download = (page: Page, record?: object) => page.evaluate(async ([account, changes]) => {
  const store = await offline.LocalStore.open(account);
  await offline.saveDownload(store, undefined, { changes, next_cursor: 'c1', has_more: false, project_ids: ['casa'], is_first: true });
  store.close();
}, [who, [{ type: 'project', id: 'casa', operation: 'upsert', record: { id: 'casa' } }, ...(record ? [{ type: 'daily_log', id: 'log', operation: 'upsert', record }] : [])] as RecordChange[]] as const);
const phone = (page: Page) => page.evaluate(async ([account, one]) => {
  const store = await offline.LocalStore.open(account);
  const [queue, photos, shown] = [await offline.listQueue(store), await offline.listPhotos(store), await offline.readClosing(store, one)];
  store.close();
  return { queue, photos: photos.map(({ daily_log_id }) => daily_log_id), ...shown };
}, [who, log] as const);

test('a log is closed and clarified without a signal, and nothing else changes in it', async ({ page }) => {
  await openPhone(page);
  await download(page);
  expect(await step(page, 'close')).toBe('Guarda la bitácora antes de cerrarla.');
  await step(page, 'save', { weather: 'sunny' });
  expect(await step(page, 'close')).toBe('Agrega al menos una actividad o un incidente antes de cerrar.');
  expect(await step(page, 'note', 'Antes de tiempo')).toBe('Esta bitácora sigue abierta. Cámbiala directamente.');
  await step(page, 'save', { entries: [activity('x', 'Zapatas')] });
  expect([await step(page, 'close'), await step(page, 'close'), await step(page, 'note', 'Llovió desde las 15:00.')]).toEqual([null, null, null]);
  const { queue, isClosing, notes } = await phone(page);
  expect(queue.map(({ type }) => type)).toEqual(['daily_log.upsert', 'daily_log.close', 'daily_log.note']);
  expect(queue.map(({ depends_on }) => depends_on)).toEqual([[], [queue[0]!.id], [queue[1]!.id]]);
  expect(queue[1]!.payload.id).toBe(queue[0]!.payload.id);
  expect([isClosing, notes]).toEqual([true, [{ id: queue[2]!.payload.id, body: 'Llovió desde las 15:00.', created_at: expect.any(String), isPending: true }]]);
  const waits = 'Esta bitácora está por cerrarse. Cancela el cierre para cambiarla.';
  expect([await step(page, 'save', { weather: 'rain' }), await step(page, 'photo')]).toEqual([waits, waits]);
  await step(page, 'forget', 'daily_log.close');
  expect((await phone(page)).queue.map(({ type }) => type)).toEqual(['daily_log.upsert']);
  expect(await step(page, 'photo')).toBeNull();
});

test('a log that the server closed only takes notes', async ({ page }) => {
  await openPhone(page);
  await download(page, closed);
  const refused = 'Esta bitácora ya se cerró. Agrega lo que falta como nota aclaratoria.';
  expect([await step(page, 'save', { weather: 'sunny' }), await step(page, 'photo'), await step(page, 'close'), await step(page, 'note', ' a '), await step(page, 'note', 'Otra nota')]).toEqual([refused, refused, null, 'Escribe entre 3 y 2,000 letras.', null]);
  const { queue, notes, isClosing } = await phone(page);
  expect(queue.map(({ type, payload }) => [type, payload.log])).toEqual([['daily_log.note', { id: 'log', project_id: 'casa', type: 'daily', log_date: '2026-01-26' }]]);
  expect([isClosing, notes.map(({ body, isPending }) => [body, isPending])]).toEqual([false, [['Llegó a las 11:30.', false], ['Otra nota', true]]]);
});

test('what arrives after the closing becomes a note, and its photos stay in the phone', async ({ page }) => {
  await openPhone(page);
  await download(page);
  await step(page, 'save', { weather: 'sunny', entries: [activity('x', 'Zapatas'), { id: 'm', kind: 'material', description: 'Cemento', payload: { quantity: '50', unit: 'bulto' } }] });
  await step(page, 'photo');
  await step(page, 'close');
  await step(page, 'note', 'Llovió desde las 15:00.');
  expect(await step(page, 'asNote')).toBe('Esta captura no llegó tarde.');
  await page.evaluate(async (account) => {
    const store = await offline.LocalStore.open(account);
    await offline.saveResults(store, [{ id: (await offline.listQueue(store))[0]!.id, status: 'rejected', error: { code: 'DAILY_LOG_CLOSED', message: 'Esta bitácora ya se cerró.' } }]);
    store.close();
  }, who);
  await download(page, closed);
  expect(await step(page, 'asNote')).toBeNull();
  const { queue, photos } = await phone(page);
  // The closing of this phone is gone, and nothing waits for it.
  expect(queue.map(({ type, depends_on, payload }) => [type, depends_on, payload.body])).toEqual([['daily_log.note', [], 'Llovió desde las 15:00.'], ['daily_log.note', [], 'Clima: Soleado\nZapatas, 50%, Zona A\nCemento, 50 bultos']]);
  expect((queue[1]!.payload.log as { id: string }).id).toBe('log');
  expect(photos).toEqual(['log']);
});

test('the closing goes up after the photos of its log, also when it joined another one', async ({ page }) => {
  await openPhone(page);
  await download(page);
  const sent: string[] = [];
  let fails = true;
  await page.route('**/api/sync/push', async (route) => {
    const { operations } = route.request().postDataJSON() as { operations: { id: string; type: string; payload: { id: string } }[] };
    sent.push(...operations.map(({ type, payload }) => (type === 'daily_log.close' ? `${type} ${payload.id}` : type)));
    await route.fulfill({ json: { results: operations.map(({ id }) => ({ id, status: 'applied', record: { id: 'log' } })) } });
  });
  await page.route('**/api/sync/pull**', (route) => route.fulfill({ json: { changes: [], next_cursor: 'c2', has_more: false, project_ids: ['casa'], is_first: false } }));
  await page.route('**/api/files', (route) => {
    sent.push(`photo ${(route.request().postDataJSON() as { daily_log_id: string }).daily_log_id}`);
    return fails ? route.abort() : route.fulfill({ json: { status: 'ready' } });
  });
  await step(page, 'save', { weather: 'sunny', entries: [activity('x', 'Zapatas')] });
  await step(page, 'photo');
  await step(page, 'close');
  await page.evaluate(async (account) => {
    const store = await offline.LocalStore.open(account);
    const states: string[] = [];
    Object.assign(globalThis, { states, syncing: offline.startSync(store, (state) => states.push(state)) });
  }, who);
  const state = () => page.evaluate(() => (globalThis as unknown as { states: string[] }).states.at(-1));
  await expect.poll(state, { timeout: 10_000 }).toBe('offline');
  expect(sent).toEqual(['daily_log.upsert', 'photo log']);
  fails = false;
  await page.evaluate(() => (globalThis as unknown as { syncing: { now: () => void } }).syncing.now());
  await expect.poll(state, { timeout: 10_000 }).toBe('synced');
  expect(sent.slice(2)).toEqual(['photo log', 'daily_log.close log']);
  expect((await phone(page)).queue).toEqual([]);
});
