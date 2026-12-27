import { expect, test, type Page } from '@playwright/test';
import type * as Queue from '@/lib/offline/queue';
import type * as Store from '@/lib/offline/store';
import { loadOffline, openPhone } from './offline';

declare const offline: typeof Queue & typeof Store;
const ana = { userId: 'ana', organizationId: 'one' };
const queueOf = (page: Page, account = ana) => page.evaluate(async (who) => {
  const store = await offline.LocalStore.open(who);
  const queue = await offline.listQueue(store);
  store.close();
  return queue;
}, account);
const capture = (page: Page, id: string, dependsOn: string[] = []) => page.evaluate(async ([who, record, needs]) => {
  const store = await offline.LocalStore.open(who);
  const started = performance.now();
  const operation = await offline.capture(store, 'quote.upsert', { id: record, project_name: 'Casa' }, needs);
  const took = performance.now() - started;
  store.close();
  return { operation, took };
}, [ana, id, dependsOn] as const);

test('a capture is saved in less than 300 ms and survives closing the app and seven days', async ({ page, context }) => {
  await openPhone(page);
  await context.setOffline(true);
  const times: number[] = [];
  for (let index = 0; index < 20; index += 1) times.push((await capture(page, `record-${index}`)).took);
  expect(times.sort((a, b) => a - b)[18]).toBeLessThan(300);
  await page.close();
  await context.setOffline(false);
  const later = await context.newPage();
  await later.clock.install({ time: Date.now() + 7 * 86_400_000 });
  await openPhone(later);
  const queue = await queueOf(later);
  expect(queue.map(({ payload, state }) => [payload.id, state])).toEqual(Array.from({ length: 20 }, (_, index) => [`record-${index}`, 'pending']));
});

test('another person on the same phone does not see the queue', async ({ page }) => {
  await openPhone(page);
  await capture(page, 'one');
  expect(await queueOf(page, { userId: 'beto', organizationId: 'one' })).toEqual([]);
  expect(await queueOf(page, { userId: 'ana', organizationId: 'two' })).toEqual([]);
  await page.evaluate((who) => offline.eraseAccount(who), { userId: 'beto', organizationId: 'one' });
  expect(await queueOf(page)).toHaveLength(1);
});

test('a refused capture waits with its dependents, and can be corrected or discarded', async ({ page }) => {
  await openPhone(page);
  const wrong = (await capture(page, 'wrong')).operation;
  const child = (await capture(page, 'child', [wrong])).operation;
  await capture(page, 'grandchild', [child]);
  await capture(page, 'free');
  const steps = await page.evaluate(async ([who, id]) => {
    const store = await offline.LocalStore.open(who);
    const ids = (list: { payload: { id: string } }[]) => list.map(({ payload }) => payload.id);
    const pending = await offline.correct(store, id, { id: 'x' }).catch((error) => error.message);
    await offline.saveResults(store, [{ id, status: 'rejected', error: { code: 'VALIDATION_FAILED', message: 'Falta el nombre.' } }]);
    const refused = await offline.listQueue(store);
    const next = await offline.correct(store, id, { id: 'other', project_name: 'Casa nueva' });
    const corrected = await offline.listQueue(store);
    await offline.saveResults(store, [{ id: next, status: 'conflict', message: 'Alguien la cambió.', current: { version: 2 } }]);
    const conflict = (await offline.listQueue(store))[0]!;
    await offline.discard(store, next);
    const left = ids(await offline.listQueue(store));
    store.close();
    return { pending, waiting: ids(offline.sendable(refused)), error: refused[0]!.error, order: ids(offline.sendable(corrected)), needs: corrected[1]!.depends_on[0] === next, isNew: next !== id, conflict: [conflict.state, conflict.current], left };
  }, [ana, wrong] as const);
  expect(steps).toEqual({
    pending: 'Only a refused capture can be corrected', waiting: ['free'], error: { code: 'VALIDATION_FAILED', message: 'Falta el nombre.' },
    order: ['wrong', 'child', 'grandchild', 'free'], needs: true, isNew: true, conflict: ['conflict', { version: 2 }], left: ['free'],
  });
});

test('a write that fails halfway saves nothing', async ({ page }) => {
  await openPhone(page);
  const message = await page.evaluate(async (who) => {
    const store = await offline.LocalStore.open(who);
    return store.write(['outbox'], async (stores) => {
      stores('outbox').add({ id: 'half' });
      throw new Error('stopped');
    }).catch((error) => error.message);
  }, ana);
  await page.reload();
  await loadOffline(page);
  expect([message, await queueOf(page)]).toEqual(['stopped', []]);
});

test('a text with broken characters does not stop the queue', async ({ page }) => {
  await openPhone(page);
  const notes = await page.evaluate(async () => {
    const store = await offline.LocalStore.open({ userId: 'ana', organizationId: 'one' });
    const id = await offline.capture(store, 'quote.upsert', { id: '1', notes: 'Muro\0 de\ud800 piedra 🧱' });
    await offline.saveResults(store, [{ id, status: 'rejected', error: { code: 'VALIDATION_FAILED', message: 'x' } }]);
    await offline.correct(store, id, { id: '1', notes: 'Losa\0' });
    await offline.capture(store, 'quote.upsert', { id: '2', items: [{ name: 'Muro\0 de\ud800 piedra 🧱' }] });
    return (await offline.listQueue(store)).map(({ payload }) => payload.notes ?? payload.items);
  });
  expect(notes).toEqual(['Losa', [{ name: 'Muro de\ufffd piedra 🧱' }]]);
});
