import { expect, test, type Page, type Route } from '@playwright/test';
import type { Download, RecordChange, Result } from '@/core/sync/domain/protocol';
import type * as Queue from '@/lib/offline/queue';
import type * as Records from '@/lib/offline/records';
import type * as Store from '@/lib/offline/store';
import type * as Sync from '@/lib/offline/sync';
import { loadOffline, openPhone } from './offline';

declare const offline: typeof Queue & typeof Records & typeof Store & typeof Sync;
type Sent = { user_id: string; organization_id: string; device_id: string; schema_version: number; operations: { id: string; payload: { id: string } }[] };
const ana = { userId: 'ana', organizationId: 'one' };
const project = (id: string, name = id): RecordChange[] => [{ type: 'project', id, operation: 'upsert', record: { id, name } }, { type: 'budget', id, operation: 'upsert', record: { id, items: [] } }];
const refuse = (route: Route, status: number, code: string) => route.fulfill({ status, json: { error: { code, message: 'x' } } });

/** A server that remembers each operation, as the real one does. */
async function serve(page: Page) {
  const server = {
    saved: new Map<string, string>(), sent: [] as Sent[], pulls: [] as string[],
    push: undefined as undefined | ((route: Route, sent: Sent) => Promise<unknown> | undefined),
    status: (() => 'applied') as (id: string) => Result['status'],
    pull: (() => ({})) as (query: URLSearchParams) => Partial<Download> | number,
  };
  await page.route('**/api/sync/push', async (route) => {
    const sent = route.request().postDataJSON() as Sent;
    server.sent.push(sent);
    const results = sent.operations.map(({ id, payload }) => {
      const status = server.status(payload.id);
      if (status === 'applied') server.saved.set(id, payload.id);
      return { id, status, record: { id: payload.id }, error: { code: 'VALIDATION_FAILED', message: 'x' }, message: 'x' };
    });
    await (server.push?.(route, sent) ?? route.fulfill({ json: { results } }));
  });
  await page.route('**/api/sync/pull**', async (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get('user_id') !== 'ana' || query.get('organization_id') !== 'one') return refuse(route, 403, 'FORBIDDEN');
    server.pulls.push(new URLSearchParams([...query].filter(([name]) => !['user_id', 'organization_id'].includes(name))).toString());
    const answer = server.pull(query);
    await (typeof answer === 'number' ? refuse(route, answer, answer === 410 ? 'CURSOR_EXPIRED' : 'INTERNAL') : route.fulfill({ json: { changes: [], next_cursor: 'c1', has_more: false, project_ids: [], is_first: false, ...answer } }));
  });
  return server;
}
const capture = (page: Page, ...ids: string[]) => page.evaluate(async ([who, records]) => {
  const store = await offline.LocalStore.open(who);
  for (const id of records) await offline.capture(store, 'quote.upsert', { id });
  store.close();
}, [ana, ids] as const);
const start = (page: Page) => page.evaluate(async (who) => {
  const store = await offline.LocalStore.open(who);
  const states: string[] = [];
  Object.assign(globalThis, { states, syncing: offline.startSync(store, (state) => states.push(state)) });
}, ana);
const state = (page: Page) => expect.poll(() => page.evaluate(() => (globalThis as unknown as { states: string[] }).states.at(-1)), { timeout: 10_000 });
const again = (page: Page) => page.evaluate(() => (globalThis as unknown as { syncing: { now: () => void } }).syncing.now());
const phone = (page: Page) => page.evaluate(async (who) => {
  const store = await offline.LocalStore.open(who);
  const kept = { queue: (await offline.listQueue(store)).map((one) => `${one.payload.id} ${one.state}`), projects: (await offline.listRecords<{ name: string }>(store, 'project')).map(({ name }) => name), budgets: (await offline.listRecords(store, 'budget')).length, synced: Boolean(await offline.lastSync(store)) };
  store.close();
  return kept;
}, ana);

test('the queue goes in order, in batches, and a refusal does not stop the rest', async ({ page }) => {
  await openPhone(page);
  const server = await serve(page);
  server.status = (id) => (id === 'r1' ? 'rejected' : id === 'r2' ? 'conflict' : 'applied');
  await capture(page, ...Array.from({ length: 60 }, (_, index) => `r${index}`));
  await start(page);
  await state(page).toBe('synced');
  expect(server.sent.map(({ operations }) => operations.length)).toEqual([50, 10]);
  expect(server.sent[0]).toMatchObject({ user_id: 'ana', organization_id: 'one', schema_version: 1, device_id: server.sent[1]!.device_id });
  expect(server.sent[0]!.operations.slice(0, 3).map(({ payload }) => payload.id)).toEqual(['r0', 'r1', 'r2']);
  expect(await phone(page)).toMatchObject({ queue: ['r1 rejected', 'r2 conflict'], synced: true });
});

test('what weighs a lot goes in several batches, and what can never go up is told', async ({ page }) => {
  await openPhone(page);
  const server = await serve(page);
  await page.evaluate(async (who) => {
    const store = await offline.LocalStore.open(who);
    for (let n = 0; n < 12; n += 1) await offline.capture(store, 'daily_log.upsert', { id: `log${n}`, text: 'ñ'.repeat(500_000) });
    const big = await offline.capture(store, 'daily_log.upsert', { id: 'big', text: 'ñ'.repeat(3_000_000) });
    await offline.capture(store, 'daily_log.close', { id: 'close' }, [big]);
    await offline.capture(store, 'quote.upsert', { id: 'last' });
    store.close();
  }, ana);
  await start(page);
  await state(page).toBe('synced');
  expect(server.sent.flatMap(({ operations }) => operations.map(({ payload }) => payload.id))).toEqual([...Array.from({ length: 12 }, (_, n) => `log${n}`), 'last']);
  expect(server.sent.every((sent) => Buffer.byteLength(JSON.stringify(sent)) < 6 * 1024 * 1024)).toBe(true);
  expect((await phone(page)).queue).toEqual(['big rejected', 'close pending']);
  expect(await page.evaluate(async (who) => { const store = await offline.LocalStore.open(who); const [one] = await offline.listQueue(store); store.close(); return one!.error!.message; }, ana)).toContain('demasiado grande');
});

test('losing the answer, or closing the app before it, saves each capture once', async ({ page, context }) => {
  await openPhone(page);
  const server = await serve(page);
  await capture(page, 'one', 'two');
  server.push = (route) => route.abort(); // the server saved it, and the phone never knew
  await start(page);
  await state(page).toBe('offline');
  expect((await phone(page)).queue).toEqual(['one pending', 'two pending']);
  let arrived = () => {};
  const arrival = new Promise<void>((resolve) => { arrived = resolve; });
  server.push = () => { arrived(); return new Promise(() => {}); };
  await Promise.all([again(page), arrival]);
  await page.close();

  const reopened = await context.newPage();
  await openPhone(reopened);
  const after = await serve(reopened);
  await start(reopened);
  await state(reopened).toBe('synced');
  expect(after.sent[0]!.operations.map(({ id }) => id)).toEqual([...server.saved.keys()]);
  expect((await phone(reopened)).queue).toEqual([]);
});

test('a capture that the server cannot save now stays, and the rest goes on', async ({ page }) => {
  await openPhone(page);
  const server = await serve(page);
  server.status = (id) => (id === 'one' ? 'retry' : 'applied');
  await capture(page, 'one', 'two');
  await start(page);
  await state(page).toBe('offline');
  expect([server.sent.length, server.pulls.length, (await phone(page)).queue]).toEqual([1, 1, ['one pending']]);
});

test('an old app or an ended session keeps the queue', async ({ page }) => {
  await openPhone(page);
  const server = await serve(page);
  await capture(page, 'one');
  for (const [status, code, expected] of [[426, 'APP_OUTDATED', 'outdated'], [401, 'UNAUTHENTICATED', 'signed_out'], [403, 'FORBIDDEN', 'other_account']] as const) {
    server.push = (route) => refuse(route, status, code);
    await (expected === 'outdated' ? start(page) : again(page));
    await state(page).toBe(expected);
  }
  expect((await phone(page)).queue).toEqual(['one pending']);
});

test('an ended access erases everything in the phone', async ({ page }) => {
  await openPhone(page);
  const server = await serve(page);
  server.pull = () => ({ changes: project('p1'), project_ids: ['p1'] });
  await start(page);
  await state(page).toBe('synced');
  await capture(page, ...Array.from({ length: 10 }, (_, index) => `r${index}`));
  server.push = (route) => refuse(route, 403, 'MEMBERSHIP_REVOKED');
  await again(page);
  await state(page).toBe('revoked');
  expect(await page.evaluate(async () => (await indexedDB.databases()).map(({ name }) => name))).toEqual([]);
});

test('projects arrive and leave with the access, and an expired cursor starts again without touching the queue', async ({ page }) => {
  await openPhone(page);
  const server = await serve(page);
  server.pull = (query) => (query.get('project_id') ? { changes: project('p2'), project_ids: ['p1', 'p2'] } : query.get('cursor') ? { changes: [project('p2')[0]!], project_ids: ['p1', 'p2'] } : { changes: project('p1'), has_more: true, is_first: true, project_ids: ['p1'] });
  await start(page);
  await state(page).toBe('synced');
  expect([server.pulls, await phone(page)]).toMatchObject([['', 'cursor=c1', 'project_id=p2'], { projects: ['p1', 'p2'], budgets: 2 }]);
  server.pull = (query) => (query.get('project_id') ? { changes: project('p3'), next_cursor: null, project_ids: ['p2', 'p3'] } : { changes: [{ type: 'project', id: 'p1', operation: 'delete' }], project_ids: ['p2', 'p3'] });
  await again(page);
  await expect.poll(async () => (await phone(page)).projects).toEqual(['p2', 'p3']);
  expect([server.pulls.at(-1), (await phone(page)).budgets]).toEqual(['project_id=p3', 2]);

  // It arrives in a page before the last one, and its download fails: it is still missing.
  server.pull = (query) => (query.get('project_id') ? 500 : { changes: query.get('cursor') === 'c1' ? [project('p4')[0]!] : [], next_cursor: 'c2', has_more: query.get('cursor') === 'c1', project_ids: ['p2', 'p3', 'p4'] });
  await again(page);
  await state(page).toBe('offline');
  expect((await phone(page)).budgets).toBe(2);
  server.pull = (query) => ({ changes: query.get('project_id') ? project('p4') : [], next_cursor: 'c2', project_ids: ['p3', 'p4'] });
  await again(page);
  await expect.poll(() => phone(page)).toMatchObject({ projects: ['p3', 'p4'], budgets: 2 });
  server.status = () => 'rejected';
  await capture(page, 'one');
  server.pull = (query) => (query.get('cursor') ? 410 : { changes: project('p2', 'Nueva'), project_ids: ['p2'] });
  await again(page);
  await expect.poll(async () => (await phone(page)).projects).toEqual(['Nueva']);
  expect((await phone(page)).queue).toEqual(['one rejected']);
});

test('it tries again after 5 and 15 seconds, and at once when the signal comes back', async ({ page }) => {
  await page.clock.install();
  await openPhone(page);
  const server = await serve(page);
  server.push = (route) => route.abort();
  await capture(page, 'one');
  await start(page);
  for (const [early, late, calls] of [[3_000, 3_200, 2], [11_000, 7_200, 3]] as const) {
    await state(page).toBe('offline');
    const before = server.sent.length;
    await page.clock.runFor(early);
    expect(server.sent.length).toBe(before);
    await page.clock.runFor(late);
    await expect.poll(() => server.sent.length).toBe(calls);
  }
  await state(page).toBe('offline');
  server.push = undefined;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await state(page).toBe('synced');
  await loadOffline(page);
  expect((await phone(page)).queue).toEqual([]);
});

test('when a tab erases the data, the other one knows that the access ended', async ({ page, context }) => {
  const other = await context.newPage();
  for (const tab of [page, other]) {
    await openPhone(tab);
    const server = await serve(tab);
    await start(tab);
    await state(tab).toBe('synced');
    if (tab === page) server.push = (route) => refuse(route, 403, 'MEMBERSHIP_REVOKED');
  }
  await capture(page, 'one');
  await again(page);
  await state(page).toBe('revoked');
  await again(other);
  await state(other).toBe('revoked');
});

test('what is captured while another tab works is sent soon after', async ({ page }) => {
  await openPhone(page);
  const server = await serve(page);
  await page.evaluate(() => new Promise<void>((held) => {
    void navigator.locks.request('sync:cc_ana_one', () => new Promise<void>((release) => { Object.assign(globalThis, { release }); held(); }));
  }));
  await capture(page, 'one');
  await start(page);
  await page.evaluate(() => (globalThis as unknown as { release: () => void }).release());
  await expect.poll(() => server.saved.size, { timeout: 8_000 }).toBe(1);
});
