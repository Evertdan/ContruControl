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

test('a new person sees every drawing of the welcome without a signal', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'allow', storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto('/');
  await ready(page);
  await page.close();
  await context.setOffline(true);
  const later = await context.newPage();
  await later.goto('/');
  for (const [title, next] of [['Tu obra, en el bolsillo', 'Siguiente'], ['Cotiza en 2 minutos', 'Siguiente'], ['Funciona sin señal', '']] as const) {
    await expect(later.getByRole('heading', { name: title })).toBeVisible();
    await expect.poll(() => later.locator('main img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    if (next) await later.getByRole('button', { name: next }).click();
  }
  await context.close();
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
  expect(kept.filter((path) => path !== '/' && !/^\/(_next\/static|brand|ilustraciones)\//.test(path))).toEqual([]);
  await context.setOffline(true);
  await expect(page.goto('/cotizacion/no-existe')).rejects.toThrow('ERR_INTERNET_DISCONNECTED');
});

const member = { user_id: 'ana', profile: { name: 'Ana', email: 'ana@example.test' }, organization: { id: 'one', name: 'Constructora de Prueba', role: 'manager', project_ids: [], read_only_since: null, limits: {} } };
const kept = (page: Page) => page.evaluate(async () => { const names: string[] = []; for (const name of await caches.keys()) for (const { url } of await (await caches.open(name)).keys()) names.push(new URL(url).pathname); return names; });

test('a private screen opens without a signal for who used it last, until the session ends', async ({ page, context }) => {
  let status = 200;
  await context.route('**/api/me', (route) => (status === 0 ? route.abort() : route.fulfill({ status, json: status === 200 ? member : { error: { code: 'UNAUTHENTICATED' } } })));
  await page.goto('/inicio');
  await expect.poll(() => kept(page), { timeout: 20_000 }).toEqual(expect.arrayContaining(['/inicio', '/cotizaciones/nueva']));
  expect(await page.evaluate(() => localStorage.getItem('cc_member'))).not.toContain('ana@example.test');
  status = 0;
  await context.setOffline(true);
  await page.goto('/cotizaciones/nueva');
  await expect(page.getByText('Sin conexión. Tus capturas se guardan aquí.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Nueva cotización' })).toBeVisible();
  // The signal comes back and the session had ended: nobody stays inside.
  status = 401;
  await context.setOffline(false);
  await expect(page).toHaveURL(/\/entrar$/);
  expect(await page.evaluate(() => localStorage.getItem('cc_member'))).toBeNull();
});

test('any answer that says the session ended forgets who used the phone', async ({ page, context }) => {
  // Only the answer of the search says it: nothing else can take the person out before.
  await context.route('**/api/**', (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (pathname === '/api/me') return route.fulfill({ json: member });
    return searchParams.get('q') ? route.fulfill({ status: 401, json: { error: { code: 'UNAUTHENTICATED', message: 'Entra de nuevo.' } } }) : route.fulfill({ json: { data: [], next_cursor: null } });
  });
  const isKnown = () => page.evaluate(() => localStorage.getItem('cc_member') !== null);
  await page.goto('/finanzas/movimientos');
  await expect.poll(isKnown).toBe(true);
  await page.getByRole('searchbox').filter({ visible: true }).first().fill('Ana');
  await expect(page).toHaveURL(/\/entrar$/);
  expect(await isKnown()).toBe(false);
});
