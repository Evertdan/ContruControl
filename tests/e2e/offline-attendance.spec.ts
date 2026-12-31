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
const worker = (employee_id: string, name: string, status?: string) => ({ employee_id, name, category: 'Fierrero', pays_overtime: true, status });
const day = (id: string, person: object, more: object = {}) => ({ type: 'attendance', id, operation: 'upsert', record: { id, ...person, project_id: 'casa', work_date: list.date, version: 3, is_paid: false, day_fraction: '0.5', overtime_hours: '2', entry_time: null, exit_time: null, budget_category_id: 'muros', ...more } }) as RecordChange;
const base = [
  { type: 'project', id: 'casa', operation: 'upsert', record: { id: 'casa' } },
  { type: 'crew', id: 'casa', operation: 'upsert', record: { id: 'casa', employees: [worker('jose', 'José', 'active'), worker('raul', 'Raúl', 'active'), worker('tomas', 'Tomás', 'active')] } },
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
const save = (page: Page, choices: Parameters<typeof Attendance.captureList>[2] | 'everybody', asked = list, reason?: string) => page.evaluate(async ([account, one, some, why]) => {
  const store = await offline.LocalStore.open(account);
  await offline.captureList(store, one, some === 'everybody' ? offline.everybodyFull(await offline.readList(store, one)) : some, why);
  store.close();
}, [who, asked, choices, reason] as const);

test.beforeEach(async ({ page }) => {
  await openPhone(page);
  await download(page);
});

test('the list of a day has its people and what was already saved', async ({ page }) => {
  const { lines } = await read(page);
  expect(lines.map(({ name, entry, is_paid }) => [name, entry?.day_fraction ?? null, is_paid])).toEqual([['Álvaro', '0.5', true], ['José', null, false], ['Raúl', '0.5', false], ['Tomás', null, false]]);
});

test('one touch marks who has nothing yet, and leaves a half day and a paid one alone', async ({ page }) => {
  await save(page, 'everybody');
  const { queue, lines } = await read(page);
  expect(queue).toHaveLength(1);
  expect(queue[0]!.payload).toMatchObject({ project_id: 'casa', date: '2026-01-26', reason: null, entries: [
    { employee_id: 'jose', version: null, day_fraction: '1', overtime_hours: '0', budget_category_id: null },
    { employee_id: 'tomas', version: null, day_fraction: '1' },
  ] });
  expect(lines.map(({ entry }) => entry?.day_fraction)).toEqual(['0.5', '1', '0.5', '1']);
  expect(queue[0]!.payload.entries).toHaveLength(2);
});

test('one touch leaves out who rests, who is not available and who this phone does not know about', async ({ page }) => {
  const some = await page.evaluate(() => {
    const line = (employee_id: string, status?: 'active' | 'resting' | 'unavailable') => ({ employee_id, name: employee_id, category: 'Ayudante', pays_overtime: false, status, is_paid: false, entry: null });
    return offline.everybodyFull([line('active', 'active'), line('resting', 'resting'), line('unavailable', 'unavailable'), line('unknown')]);
  });
  expect(some).toEqual([{ employee_id: 'active', day_fraction: '1' }]);
});

test('a new list of the same day takes the place of the one that was waiting', async ({ page }) => {
  await save(page, 'everybody');
  const before = (await read(page)).queue[0]!;
  await save(page, [{ employee_id: 'jose', day_fraction: '0' }]);
  const { queue } = await read(page);
  expect(queue).toHaveLength(1);
  expect([queue[0]!.id === before.id, queue[0]!.payload.id === before.payload.id]).toEqual([false, true]);
  expect((queue[0]!.payload.entries as { day_fraction: string; version: number | null }[]).map(({ day_fraction, version }) => [day_fraction, version])).toEqual([['0', null], ['1', null]]);
  const today = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
  await save(page, [{ employee_id: 'jose', day_fraction: '1' }], { ...list, date: today });
  expect((await read(page)).queue.map(({ payload }) => [payload.date, payload.reason])).toEqual([['2026-01-26', null], [today, 'Cambio del mismo día.']]);
  // Changing the list again does not lose why it was corrected.
  await save(page, 'everybody', list, 'Faltó Luis.');
  await save(page, 'everybody');
  expect((await read(page)).queue.map(({ payload }) => payload.reason)).toContain('Faltó Luis.');
});

test('two lists of the same day are compared, and each difference is decided', async ({ page }) => {
  await save(page, [{ employee_id: 'jose', day_fraction: '1' }, { employee_id: 'raul', day_fraction: '0' }, { employee_id: 'tomas', day_fraction: '1' }]);
  const theirs = (employee_id: string, name: string, day_fraction: string, version: number) => ({ employee_id, name, saved: { id: name, version, is_paid: false, day_fraction, overtime_hours: '0', entry_time: null, exit_time: null, budget_category_id: null } });
  const current = { project_id: 'casa', date: list.date, authors: { raul: { name: 'María', at: '2026-01-26T18:40:00Z' } }, employees: [theirs('jose', 'José', '1', 1), theirs('raul', 'Raúl', '0.5', 4), { employee_id: 'tomas', name: 'Tomás', saved: null }] };
  const answer = await page.evaluate(async ([account, other]) => {
    const store = await offline.LocalStore.open(account);
    const id = (await offline.listQueue(store))[0]!.id;
    await offline.saveResults(store, [{ id, status: 'conflict', current: other, message: 'x' }]);
    const seen = offline.compareLists(await offline.listQueue(store), id);
    const incomplete = await offline.decideList(store, id, {}).then(() => 'saved', () => 'refused');
    await offline.decideList(store, id, { raul: 'mine' });
    const mine = await offline.listQueue(store);
    const again = mine[0]!.id;
    await offline.saveResults(store, [{ id: again, status: 'conflict', current: other, message: 'x' }]);
    await offline.decideList(store, again, { raul: 'theirs' });
    const last = await offline.listQueue(store);
    store.close();
    return { seen, incomplete, mine, last };
  }, [who, current] as const);
  expect(answer.seen).toMatchObject({ equal: 1, differences: [{ employee_id: 'raul', name: 'Raúl', mine: { day_fraction: '0' }, theirs: { day_fraction: '0.5', version: 4 }, author: { name: 'María' } }] });
  expect(answer.incomplete).toBe('refused');
  const raul = ({ payload }: Queue.Queued) => (payload.entries as { employee_id: string }[]).find(({ employee_id }) => employee_id === 'raul');
  expect([answer.mine.length, answer.mine[0]!.state, answer.mine[0]!.payload.reason]).toEqual([1, 'pending', 'Comparó las dos listas.']);
  expect(raul(answer.mine[0]!)).toMatchObject({ day_fraction: '0', version: 4 });
  expect(raul(answer.last[0]!)).toMatchObject({ day_fraction: '0.5', version: 4 });
});

test('a holiday that an old capture does not mention is no difference, and one that it denies is', async ({ page }) => {
  await save(page, [{ employee_id: 'jose', day_fraction: '0' }, { employee_id: 'tomas', day_fraction: '0', is_holiday: false }], { projectId: 'casa', date: '2027-01-01' });
  const saved = { version: 2, is_paid: false, day_fraction: '0', overtime_hours: '0', entry_time: null, exit_time: null, budget_category_id: null, is_holiday: true };
  const current = { authors: {}, employees: [{ employee_id: 'jose', name: 'José', saved }, { employee_id: 'tomas', name: 'Tomás', saved }] };
  const seen = await page.evaluate(async ([account, other]) => {
    const store = await offline.LocalStore.open(account);
    const { id, payload } = (await offline.listQueue(store))[0]!;
    await offline.saveResults(store, [{ id, status: 'conflict', current: other, message: 'x' }]);
    const answer = { payload, ...offline.compareLists(await offline.listQueue(store), id), lines: await offline.readList(store, { projectId: 'casa', date: '2027-01-01' }) };
    store.close();
    return answer;
  }, [who, current] as const);
  // What was not known is not made up.
  expect((seen.payload.entries as object[])[0]).not.toHaveProperty('is_holiday');
  expect([seen.equal, seen.differences.map(({ employee_id }) => employee_id)]).toEqual([1, ['tomas']]);
  expect(seen.lines.every(({ pays_overtime }) => pays_overtime)).toBe(true);
});
