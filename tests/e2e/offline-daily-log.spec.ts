import { expect, test, type Page } from '@playwright/test';
import type { RecordChange } from '@/core/sync/domain/protocol';
import type * as Logs from '@/lib/offline/daily-logs';
import type * as Photos from '@/lib/offline/photos';
import type * as Queue from '@/lib/offline/queue';
import type * as Records from '@/lib/offline/records';
import type * as Store from '@/lib/offline/store';
import { openPhone } from './offline';

declare const offline: typeof Logs & typeof Photos & typeof Queue & typeof Records & typeof Store;
const who = { userId: 'ana', organizationId: 'one' };
const log = { projectId: 'casa', date: '2026-01-27', type: 'daily' as const };
const activity = (id: string, description: string) => ({ id, kind: 'activity', description, payload: { progress: null, location: null, result: 'advanced' } });
const saved = { id: 'log', project_id: 'casa', type: 'daily', log_date: log.date, status: 'draft', version: 2, weather: 'sunny', workers_present: 4, entries: [{ ...activity('a', 'Colado'), version: 1, author: 'Luis' }, { ...activity('b', 'Cimbra'), version: 3, author: 'Luis' }], photos: [{ id: 'old' }] };
const day = (id: string, day_fraction: string) => ({ type: 'attendance', id, operation: 'upsert', record: { id, project_id: 'casa', work_date: log.date, employee_id: id, name: id, category: 'Fierrero', pays_overtime: false, version: 1, is_paid: false, day_fraction } });
const download = (page: Page, records: object[]) => page.evaluate(async ([account, changes]) => {
  const store = await offline.LocalStore.open(account);
  await offline.saveDownload(store, undefined, { changes, next_cursor: 'c1', has_more: false, project_ids: ['casa'], is_first: true });
  store.close();
}, [who, [{ type: 'project', id: 'casa', operation: 'upsert', record: { id: 'casa' } }, ...records] as RecordChange[]] as const);
const withLog = (page: Page) => download(page, [{ type: 'daily_log', id: 'log', operation: 'upsert', record: saved }]);
const save = (page: Page, change: Logs.LogChange, asked: Logs.LogOf = log) => page.evaluate(async ([account, one, what]) => {
  const store = await offline.LocalStore.open(account);
  await offline.captureLog(store, one, what);
  store.close();
}, [who, asked, change] as const);
const read = (page: Page) => page.evaluate(async ([account, one]) => {
  const store = await offline.LocalStore.open(account);
  const answer = { shown: await offline.readLog(store, one), queue: await offline.listQueue(store) };
  store.close();
  return answer;
}, [who, log] as const);

test.beforeEach(({ page }) => openPhone(page));

test('a day without a log starts one, with the people of the list, and later changes join the same capture', async ({ page }) => {
  await download(page, [day('jose', '1'), day('raul', '0.5'), day('tomas', '0')]);
  await expect(save(page, { entries: [activity('x', 'Zapatas')] })).rejects.toThrow('needs its weather');
  await save(page, { weather: 'rainy', entries: [activity('x', 'Zapatas'), activity('y', 'Trabes')] });
  await save(page, { entries: [activity('x', 'Zapatas del eje A')], removed: ['y'] });
  await save(page, { weather: 'extreme' }, { ...log, type: 'incident', id: 'other' });
  const { shown, queue } = await read(page);
  expect(shown).toMatchObject({ weather: 'rainy', workers_present: null, present: 2, status: 'draft', entries: [{ id: 'x', description: 'Zapatas del eje A' }] });
  expect(queue).toHaveLength(2);
  expect(queue[0]!.payload).toMatchObject({ project_id: 'casa', type: 'daily', version: null, weather: 'rainy', entries: [{ id: 'x', version: null }], removed: [{ id: 'y', version: 1 }] });
});

test('on a log of the server, only what this person changed is sent', async ({ page }) => {
  await withLog(page);
  await save(page, { entries: [activity('b', 'Cimbra lista'), activity('c', 'Varilla')], removed: ['a'] });
  const { shown, queue } = await read(page);
  expect(shown).toMatchObject({ id: 'log', weather: 'sunny', workers_present: 4 });
  expect(shown.entries.map(({ description, author }) => [description, author])).toEqual([['Cimbra lista', 'Luis'], ['Varilla', undefined]]);
  expect(queue[0]!.payload).toEqual({
    id: 'log', project_id: 'casa', type: 'daily', log_date: log.date, version: 2, weather: null, workers_present: null, removed: [{ id: 'a', version: 1 }],
    entries: [{ ...activity('b', 'Cimbra lista'), version: 3 }, { ...activity('c', 'Varilla'), version: null }],
  });
});

test('only what two people changed is asked, and the choice is sent with the rest', async ({ page }) => {
  await withLog(page);
  await save(page, { weather: 'rainy', workers_present: 4, entries: [activity('b', 'Cimbra lista'), activity('c', 'Varilla')], removed: ['a'] });
  const current = { ...saved, version: 5, weather: 'cloudy', authors: { a: { name: 'Eva', at: '2026-01-27T18:40:00Z' } }, entries: [{ ...activity('a', 'Colado de losa'), version: 2, author: 'Eva' }, { ...activity('b', 'Cimbra a medias'), version: 4, author: 'Eva' }] };
  const { differences, older, refused, payload } = await page.evaluate(async ([account, theirs]) => {
    const store = await offline.LocalStore.open(account);
    const id = (await offline.listQueue(store))[0]!.id;
    await offline.saveResults(store, [{ id, status: 'conflict', current: theirs, message: 'x' }]);
    const found = offline.compareLogs(await offline.listQueue(store), id);
    const { authors: _, ...older } = theirs;
    const unnamed = offline.compareLogs((await offline.listQueue(store)).map((one) => ({ ...one, current: older })), id);
    const without = await offline.decideLog(store, id, { weather: 'mine' }).then(() => 'sent', (error) => error.message);
    await offline.decideLog(store, id, { weather: 'theirs', a: 'theirs', b: 'mine' });
    const [sent] = await offline.listQueue(store);
    store.close();
    return { differences: found, older: unnamed, refused: without, payload: sent!.payload };
  }, [who, current] as const);
  expect(differences.map(({ key }) => key)).toEqual(['weather', 'b', 'a']);
  expect(differences[2]).toMatchObject({ mine: null, theirs: { description: 'Colado de losa' }, author: { name: 'Eva', at: '2026-01-27T18:40:00Z' } });
  expect(older.map(({ key, author }) => [key, author])).toEqual([['weather', undefined], ['b', undefined], ['a', undefined]]);
  expect(differences.slice(0, 2).map(({ author }) => author)).toEqual([undefined, undefined]);
  expect(refused).toBe('Each difference needs a choice');
  expect(payload).toMatchObject({ version: 5, weather: null, workers_present: 4, removed: [], entries: [{ id: 'b', description: 'Cimbra lista', version: 4 }, { id: 'c', version: null }] });
});

const addPhotos = (page: Page, many: number) => page.evaluate(async ([account, one, count]) => {
  const store = await offline.LocalStore.open(account);
  const files = Array.from({ length: count }, () => ({ name: 'obra.jpg', type: 'image/jpeg' as const, bytes: new ArrayBuffer(8) }));
  const problem = await offline.addLogPhotos(store, one, files).then(() => null, (error) => error.message);
  const owners = (await offline.listPhotos(store)).map(({ daily_log_id }) => daily_log_id);
  store.close();
  return { problem, owners };
}, [who, log, many] as const);

test('the photos wait for their log, up to 20, and go with it when it joins the one of another person', async ({ page }) => {
  await download(page, []);
  expect((await addPhotos(page, 1)).problem).toBe('The log is saved before its photos');
  await save(page, { weather: 'sunny', entries: [activity('x', 'Zapatas')] });
  const { payload, id } = (await read(page)).queue[0]!;
  expect(await addPhotos(page, 2)).toEqual({ problem: null, owners: [payload.id, payload.id] });
  await page.evaluate(async ([account, operation]) => {
    const store = await offline.LocalStore.open(account);
    await offline.saveResults(store, [{ id: operation, status: 'applied', record: { id: 'log' } }]);
    store.close();
  }, [who, id] as const);
  await withLog(page);
  expect(await addPhotos(page, 18)).toEqual({ problem: 'Una bitácora admite hasta 20 fotos.', owners: ['log', 'log'] });
  expect((await addPhotos(page, 17)).problem).toBeNull();
  // Forgetting a change to the log does not lose its photos.
  await save(page, { entries: [activity('y', 'Trabes')] });
  const kept = await page.evaluate(async (account) => {
    const store = await offline.LocalStore.open(account);
    await offline.discard(store, (await offline.listQueue(store))[0]!.id);
    const all = await offline.photoIds(store);
    store.close();
    return all.length;
  }, who);
  expect(kept).toBe(19);
});

test('forgetting a capture keeps its photos when the server already has the log of that day', async ({ page }) => {
  await download(page, []);
  const forget = () => page.evaluate(async (account) => {
    const store = await offline.LocalStore.open(account);
    await offline.discard(store, (await offline.listQueue(store))[0]!.id);
    const owners = (await offline.listPhotos(store)).map(({ daily_log_id }) => daily_log_id);
    store.close();
    return owners;
  }, who);
  await save(page, { weather: 'sunny', entries: [activity('x', 'Zapatas')] });
  await addPhotos(page, 1);
  expect(await forget()).toEqual([]);
  await save(page, { weather: 'sunny', entries: [activity('x', 'Zapatas')] });
  await addPhotos(page, 1);
  await withLog(page);
  expect(await forget()).toEqual(['log']);
});

test('a photo of the camera has its place only when the person allows it', async ({ page, context }) => {
  const place = () => page.evaluate(() => offline.currentPlace());
  expect(await place()).toEqual({});
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 19.04321149, longitude: -98.198765 });
  expect(await place()).toEqual({ latitude: 19.043211, longitude: -98.198765 });
});
