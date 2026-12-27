import { expect, test, type Page } from '@playwright/test';
import type { RecordChange } from '@/core/sync/domain/protocol';
import type * as Logs from '@/lib/offline/daily-logs';
import type * as Queue from '@/lib/offline/queue';
import type * as Records from '@/lib/offline/records';
import type * as Store from '@/lib/offline/store';
import { openPhone } from './offline';

declare const offline: typeof Logs & typeof Queue & typeof Records & typeof Store;
const who = { userId: 'ana', organizationId: 'one' };
const log = { projectId: 'casa', date: '2026-01-27', type: 'daily' as const };
const activity = (id: string, description: string) => ({ id, kind: 'activity', description, payload: { progress: null, location: null, result: 'advanced' } });
const saved = { id: 'log', project_id: 'casa', type: 'daily', log_date: log.date, status: 'draft', version: 2, weather: 'sunny', workers_present: 4, entries: [{ ...activity('a', 'Colado'), version: 1, author: 'Luis' }, { ...activity('b', 'Cimbra'), version: 3, author: 'Luis' }] };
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
  const current = { ...saved, version: 5, weather: 'cloudy', entries: [{ ...activity('a', 'Colado de losa'), version: 2, author: 'Eva' }, { ...activity('b', 'Cimbra a medias'), version: 4, author: 'Eva' }] };
  const { differences, refused, payload } = await page.evaluate(async ([account, theirs]) => {
    const store = await offline.LocalStore.open(account);
    const id = (await offline.listQueue(store))[0]!.id;
    await offline.saveResults(store, [{ id, status: 'conflict', current: theirs, message: 'x' }]);
    const found = offline.compareLogs(await offline.listQueue(store), id);
    const without = await offline.decideLog(store, id, { weather: 'mine' }).then(() => 'sent', (error) => error.message);
    await offline.decideLog(store, id, { weather: 'theirs', a: 'theirs', b: 'mine' });
    const [sent] = await offline.listQueue(store);
    store.close();
    return { differences: found, refused: without, payload: sent!.payload };
  }, [who, current] as const);
  expect(differences.map(({ key }) => key)).toEqual(['weather', 'b', 'a']);
  expect(differences[2]).toMatchObject({ mine: null, theirs: { description: 'Colado de losa', author: 'Eva' } });
  expect(refused).toBe('Each difference needs a choice');
  expect(payload).toMatchObject({ version: 5, weather: null, workers_present: 4, removed: [], entries: [{ id: 'b', description: 'Cimbra lista', version: 4 }, { id: 'c', version: null }] });
});
