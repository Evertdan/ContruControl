import { expect, test, type Page } from '@playwright/test';
import type { RecordChange } from '@/core/sync/domain/protocol';
import type * as Attendance from '@/lib/offline/attendance';
import type * as Queue from '@/lib/offline/queue';
import type * as Records from '@/lib/offline/records';
import type * as Store from '@/lib/offline/store';
import { openPhone } from './offline';

declare const offline: typeof Attendance & typeof Queue & typeof Records & typeof Store;
const who = { userId: 'ana', organizationId: 'one' };
const list = { projectId: 'casa', date: '2026-01-26' };
const worker = (employee_id: string, name: string) => ({ employee_id, name, category: 'Fierrero', pays_overtime: true });
const day = (id: string, person: object, more: object = {}) => ({ type: 'attendance', id, operation: 'upsert', record: { id, ...person, project_id: 'casa', work_date: list.date, version: 3, is_paid: false, day_fraction: '0.5', overtime_hours: '2', entry_time: null, exit_time: null, budget_category_id: 'muros', ...more } }) as RecordChange;
const base = [
  { type: 'project', id: 'casa', operation: 'upsert', record: { id: 'casa' } },
  { type: 'crew', id: 'casa', operation: 'upsert', record: { id: 'casa', employees: [worker('jose', 'José'), worker('raul', 'Raúl'), worker('tomas', 'Tomás')] } },
  day('d1', worker('raul', 'Raúl')), day('d2', worker('alvaro', 'Álvaro'), { is_paid: true }), day('d3', worker('jose', 'José'), { work_date: '2026-01-25' }),
] as RecordChange[];
const download = (page: Page) => page.evaluate(async ([account, changes]) => {
  const store = await offline.LocalStore.open(account);
  await offline.saveDownload(store, undefined, { changes, next_cursor: 'c1', has_more: false, project_ids: ['casa'], is_first: true });
  store.close();
}, [who, base] as const);
const read = (page: Page) => page.evaluate(async ([account, asked]) => {
  const store = await offline.LocalStore.open(account);
  const answer = { lines: await offline.readList(store, asked), queue: await offline.listQueue(store) };
  store.close();
  return answer;
}, [who, list] as const);
const save = (page: Page, choices: Parameters<typeof Attendance.captureList>[2] | 'everybody', asked = list) => page.evaluate(async ([account, one, some]) => {
  const store = await offline.LocalStore.open(account);
  await offline.captureList(store, one, some === 'everybody' ? offline.everybodyFull(await offline.readList(store, one)) : some);
  store.close();
}, [who, asked, choices] as const);

test.beforeEach(async ({ page }) => {
  await openPhone(page);
  await download(page);
});

test('the list of a day has its people and what was already saved', async ({ page }) => {
  const { lines } = await read(page);
  expect(lines.map(({ name, entry, is_paid }) => [name, entry?.day_fraction ?? null, is_paid])).toEqual([['Álvaro', '0.5', true], ['José', null, false], ['Raúl', '0.5', false], ['Tomás', null, false]]);
});

test('one touch marks everybody, keeps the overtime and leaves a paid day alone', async ({ page }) => {
  await save(page, 'everybody');
  const { queue, lines } = await read(page);
  expect(queue).toHaveLength(1);
  expect(queue[0]!.payload).toMatchObject({ project_id: 'casa', date: '2026-01-26', reason: null, entries: [
    { employee_id: 'jose', version: null, day_fraction: '1', overtime_hours: '0', budget_category_id: null },
    { employee_id: 'raul', version: 3, day_fraction: '1', overtime_hours: '2', budget_category_id: 'muros' },
    { employee_id: 'tomas', version: null, day_fraction: '1' },
  ] });
  expect(lines.map(({ entry }) => entry?.day_fraction)).toEqual(['0.5', '1', '1', '1']);
});

test('a new list of the same day takes the place of the one that was waiting', async ({ page }) => {
  await save(page, 'everybody');
  const before = (await read(page)).queue[0]!;
  await save(page, [{ employee_id: 'jose', day_fraction: '0' }]);
  const { queue } = await read(page);
  expect(queue).toHaveLength(1);
  expect([queue[0]!.id === before.id, queue[0]!.payload.id === before.payload.id]).toEqual([false, true]);
  expect((queue[0]!.payload.entries as { day_fraction: string; version: number | null }[]).map(({ day_fraction, version }) => [day_fraction, version])).toEqual([['0', null], ['1', 3], ['1', null]]);
  const today = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
  await save(page, [{ employee_id: 'jose', day_fraction: '1' }], { ...list, date: today });
  expect((await read(page)).queue.map(({ payload }) => [payload.date, payload.reason])).toEqual([['2026-01-26', null], [today, 'Cambio del mismo día.']]);
});
