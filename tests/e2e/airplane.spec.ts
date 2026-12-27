import { expect, test, type Page } from '@playwright/test';
import type * as Queue from '@/lib/offline/queue';
import type * as Store from '@/lib/offline/store';
import { loadOffline } from './offline';

declare const offline: typeof Queue & typeof Store;
test.use({ serviceWorkers: 'allow' });

const ready = (page: Page) => page.evaluate(async () => { await navigator.serviceWorker.ready; });
const shells = (page: Page) => page.evaluate(async () => (await caches.keys()).filter((name) => name.startsWith('shell-')));
const queue = (page: Page, add?: string) => page.evaluate(async (id) => {
  const store = await offline.LocalStore.open({ userId: 'ana', organizationId: 'one' });
  if (id) await offline.capture(store, 'quote.upsert', { id });
  const ids = (await offline.listQueue(store)).map(({ payload }) => payload.id);
  store.close();
  return ids;
}, add);

test('the app opens in airplane mode, complete, with what was captured', async ({ page, context }) => {
  await page.goto('/');
  await ready(page);
  await loadOffline(page);
  await queue(page, 'one');
  await page.close();
  await context.setOffline(true);
  const later = await context.newPage();
  const errors: string[] = [];
  later.on('pageerror', ({ message }) => errors.push(message));
  await later.goto('/');
  await expect(later.getByRole('heading', { name: 'ContruControl' })).toBeVisible();
  expect(await later.locator('h1 img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  expect(await later.evaluate(() => getComputedStyle(document.querySelector('.cc-splash')!).backgroundColor)).toBe('rgb(34, 42, 50)');
  // The images that only the style sheet names.
  expect(await later.evaluate(() => fetch('/brand/greca-vigas-inversa.svg').then(({ ok }) => ok, () => false))).toBe(true);
  await loadOffline(later);
  expect([await queue(later), errors]).toEqual([['one'], []]);
});

test('updating the app keeps the queue and removes the old files', async ({ page, context }) => {
  await page.goto('/');
  await ready(page);
  await loadOffline(page);
  await queue(page, 'one');
  const [before] = await shells(page);
  await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js?v=next'); });
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.waiting?.state)).toBe('installed');
  expect(await shells(page)).toHaveLength(2);
  await page.close(); // the old one works until its last page closes
  const later = await context.newPage();
  await later.goto('/estado');
  await expect.poll(() => shells(later), { timeout: 10_000 }).toEqual(['shell-next']);
  await loadOffline(later);
  expect([before, await queue(later)]).toEqual([expect.not.stringContaining('next'), ['one']]);
});

test('it keeps no answer of the API nor a quote of a client', async ({ page, context }) => {
  await page.goto('/');
  await ready(page);
  await page.reload();
  await page.evaluate(() => fetch('/api/health'));
  await page.goto('/cotizacion/no-existe');
  const kept = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map(({ url }) => new URL(url).pathname)))).flat());
  expect(kept.filter((path) => path !== '/' && !/^\/(_next\/static|brand)\//.test(path))).toEqual([]);
  await context.setOffline(true);
  await expect(page.goto('/cotizacion/no-existe')).rejects.toThrow('ERR_INTERNET_DISCONNECTED');
});
