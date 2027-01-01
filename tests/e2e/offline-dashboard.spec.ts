import { expect, test, type Page } from '@playwright/test';
import type * as Dashboard from '@/lib/offline/dashboard';
import type * as Records from '@/lib/offline/records';
import type * as Store from '@/lib/offline/store';
import { openPhone } from './offline';

declare const offline: typeof Dashboard & typeof Records & typeof Store;
const ana = { userId: 'ana', organizationId: 'one' };
const start = { user_id: 'ana', organization_id: 'one', generated_at: '2026-01-27T20:32:00.000Z', money: { current: { flow_cents: 17_300_000 } } };
const load = (page: Page, query: Record<string, string> = {}, who = ana) => page.evaluate(async ([account, asked]) => {
  const store = await offline.LocalStore.open(account);
  const shown = await offline.loadDashboard(store, asked);
  store.close();
  return shown;
}, [who, query] as const);
const restart = (page: Page) => page.evaluate(async (account) => {
  const store = await offline.LocalStore.open(account);
  await offline.saveDownload(store, undefined, { changes: [], next_cursor: 'c1', has_more: false, project_ids: [], is_first: true });
  store.close();
}, ana);
const serve = (page: Page, status: number, json: object) => page.unroute('**/api/dashboard**').then(() => page.route('**/api/dashboard**', (route) => route.fulfill({ status, json })));

test('without a signal it shows the last data and when it was true', async ({ page, context }) => {
  await openPhone(page);
  await serve(page, 200, start);
  expect(await load(page)).toEqual({ data: start, isSaved: false });
  await page.unroute('**/api/dashboard**');
  await context.setOffline(true);
  expect(await load(page)).toEqual({ data: start, isSaved: true });
  // Another period was never the start, so there is nothing true to show.
  expect(await load(page, { period: 'year' })).toBeUndefined();
  await context.setOffline(false);
  await serve(page, 503, { error: { code: 'UNAVAILABLE', message: 'x' } });
  expect(await load(page)).toEqual({ data: start, isSaved: true });
});

test('a filter does not replace the start that was saved', async ({ page }) => {
  await openPhone(page);
  await serve(page, 200, start);
  await load(page);
  await serve(page, 200, { ...start, generated_at: 'later' });
  expect((await load(page, { period: 'year' }))?.data.generated_at).toBe('later');
  await serve(page, 500, {});
  expect((await load(page))?.data.generated_at).toBe(start.generated_at);
});

test('the data of another account is neither shown nor kept, and it goes away when the access changes', async ({ page }) => {
  await openPhone(page);
  await serve(page, 200, start);
  await load(page);
  expect(await load(page, {}, { userId: 'luis', organizationId: 'one' })).toBeUndefined();
  await serve(page, 401, { error: { code: 'UNAUTHENTICATED', message: 'x' } });
  expect(await load(page)).toBeUndefined();
  await serve(page, 500, {});
  expect(await load(page, {}, { userId: 'luis', organizationId: 'one' })).toBeUndefined();
  expect((await load(page))?.isSaved).toBe(true);
  // The role or the projects changed: the phone downloads everything again.
  await restart(page);
  expect(await load(page)).toBeUndefined();
});

test('an answer that was on its way when the access changed is not kept', async ({ page }) => {
  await openPhone(page);
  await restart(page);
  await page.route('**/api/dashboard**', async (route) => { await restart(page); await route.fulfill({ json: start }); });
  expect((await load(page))?.isSaved).toBe(false);
  await serve(page, 500, {});
  expect(await load(page)).toBeUndefined();
});

test('what was asked ahead is kept without asking again, unless it failed, is of somebody else or the access changed', async ({ page }) => {
  await openPhone(page);
  let asked = 0;
  await page.route('**/api/dashboard**', (route) => { asked += 1; return route.fulfill({ json: { ...start, generated_at: 'asked' } }); });
  const loadAhead = (ahead: object | null, restarts = false) => page.evaluate(async ([account, first, isRestarted]) => {
    const store = await offline.LocalStore.open(account);
    const before = await offline.readRestarts(store);
    const arrives = new Promise<void>((resolve) => { setTimeout(resolve, 100); }).then(async () => {
      if (isRestarted) await offline.saveDownload(store, undefined, { changes: [], next_cursor: 'c1', has_more: false, project_ids: [], is_first: true });
      return first ? { restarts: before, data: first as Dashboard.Dashboard } : undefined;
    });
    const shown = await offline.loadDashboard(store, {}, arrives);
    const isKept = await offline.isStartKept(store);
    store.close();
    return [shown?.data.generated_at, isKept];
  }, [ana, ahead, restarts] as const);
  expect(await loadAhead(start, true)).toEqual([start.generated_at, false]);
  expect(await loadAhead(start)).toEqual([start.generated_at, true]);
  expect(asked).toBe(0);
  for (const other of [null, { ...start, user_id: 'luis' }, { ...start, organization_id: 'two' }]) expect(await loadAhead(other)).toEqual(['asked', true]);
  expect(asked).toBe(3);
});

test('the start is shown although the phone has no room to keep it', async ({ page }) => {
  await openPhone(page);
  await serve(page, 200, start);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...one) {
      if (one[1] === 'dashboard') throw new DOMException('No room', 'QuotaExceededError');
      return put.apply(this, one);
    };
  });
  expect(await load(page)).toEqual({ data: start, isSaved: false });
});
