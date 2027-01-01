import { randomBytes } from 'node:crypto';
import { expect, test, type Page, type Route } from '@playwright/test';
import sharp from 'sharp';
import type * as Photos from '@/lib/offline/photos';
import type * as Queue from '@/lib/offline/queue';
import type * as Store from '@/lib/offline/store';
import type * as Sync from '@/lib/offline/sync';
import { loadOffline, openPhone } from './offline';

declare const offline: typeof Photos & typeof Queue & typeof Store & typeof Sync;
const ana = { userId: 'ana', organizationId: 'one' };

/** What the phone makes of a file. */
const prepare = (page: Page, name: string, type: string, content: Buffer) =>
  page.evaluate(async ([title, kind, base64]) => {
    const bytes = Uint8Array.from(atob(base64), (one) => one.charCodeAt(0));
    try {
      const { bytes: result, ...rest } = await offline.prepareFile(new File([bytes], title, { type: kind, lastModified: Date.UTC(2026, 0, 18) }));
      let text = '';
      for (const byte of new Uint8Array(result)) text += String.fromCharCode(byte);
      return { ...rest, content: btoa(text) };
    } catch (error) {
      return { problem: error instanceof offline.FileProblem ? error.message : String(error) };
    }
  }, [name, type, content.toString('base64')] as const) as Promise<{ name: string; type: string; captured_at?: string; content: string; problem?: string }>;

test('a photo is reduced to 1600 px and 1 MB, straight and without hidden data', async ({ page }) => {
  await openPhone(page);
  // Noise is the worst case to compress. The camera saved it lying down, with its place.
  const camera = await sharp(randomBytes(2400 * 1800 * 3), { raw: { width: 2400, height: 1800, channels: 3 } })
    .jpeg({ quality: 60 }).withMetadata({ orientation: 6 }).withExifMerge({ IFD3: { GPSLatitudeRef: 'N' } }).toBuffer();
  expect((await sharp(camera).metadata()).orientation).toBe(6);
  const made = await prepare(page, 'IMG_1.HEIC.jpeg', 'image/jpeg', camera);
  const bytes = Buffer.from(made.content, 'base64');
  const { width, height, format, exif, xmp } = await sharp(bytes).metadata();
  expect({ ...made, content: undefined }).toEqual({ name: 'IMG_1.HEIC.jpg', type: 'image/jpeg', captured_at: '2026-01-18T00:00:00.000Z' });
  expect([format, exif, xmp]).toEqual(['jpeg', undefined, undefined]);
  expect(bytes.length).toBeLessThanOrEqual(1024 * 1024);
  expect(height).toBeLessThanOrEqual(1600);
  expect(height / width).toBeCloseTo(2400 / 1800, 1);

  const ticket = await sharp({ create: { width: 300, height: 200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  const small = await sharp(Buffer.from((await prepare(page, 'ticket.png', 'image/png', ticket)).content, 'base64')).raw().toBuffer({ resolveWithObject: true });
  expect([small.info.width, small.info.height, small.data[0]]).toEqual([300, 200, 255]);
});

test('a PDF or an XML goes as it is, up to 10 MB, and other files are explained', async ({ page }) => {
  await openPhone(page);
  const pdf = Buffer.from('%PDF-1.7 factura');
  expect(await prepare(page, 'Factura.pdf', 'application/pdf', pdf)).toEqual({ name: 'Factura.pdf', type: 'application/pdf', content: pdf.toString('base64') });
  expect((await prepare(page, 'cfdi.xml', '', Buffer.from('<?xml version="1.0"?><a/>'))).type).toBe('application/xml');
  expect((await prepare(page, 'Grande.pdf', 'application/pdf', Buffer.concat([pdf, Buffer.alloc(10 * 1024 * 1024)]))).problem).toBe('El archivo pesa más de 10 MB.');
  expect((await prepare(page, 'virus.exe', 'application/octet-stream', Buffer.from('MZ'))).problem).toBe('Usa una foto, un PDF o un XML.');
  expect((await prepare(page, 'rota.jpg', 'image/jpeg', Buffer.from('nada'))).problem).toBe('No pudimos abrir esta imagen. Usa una foto JPG o PNG.');
});

type Sent = { id: string; transaction_id: string; size: number; sha256: string };
/** A server that accepts everything. Each test changes the part that it needs. */
async function serve(page: Page) {
  const server = { refuses: '', log: [] as string[], files: new Map<string, Sent>(), ask: undefined as ((route: Route, file: Sent) => Promise<void> | undefined) | undefined, put: undefined as ((route: Route) => Promise<void> | undefined) | undefined };
  await page.route('**/api/sync/push', async (route) => {
    const { operations } = route.request().postDataJSON() as { operations: { id: string; payload: { id: string } }[] };
    server.log.push(...operations.map(({ payload }) => `record ${payload.id}`));
    await route.fulfill({ json: { results: operations.map(({ id, payload }) => (payload.id === server.refuses ? { id, status: 'rejected', error: { code: 'VALIDATION_FAILED', message: 'Revisa el gasto.' } } : { id, status: 'applied', record: {} })) } });
  });
  await page.route('**/api/sync/pull**', (route) => route.fulfill({ json: { changes: [], next_cursor: 'c1', has_more: false, project_ids: [], is_first: false } }));
  await page.route('**/api/files', async (route) => {
    const file = route.request().postDataJSON() as Sent;
    server.files.set(file.id, file);
    server.log.push(`ask ${file.transaction_id}`);
    await (server.ask?.(route, file) ?? route.fulfill({ json: { id: file.id, status: 'pending', upload: { url: `/upload/${file.id}`, headers: { 'content-type': 'application/pdf' } } } }));
  });
  await page.route('**/upload/*', async (route) => {
    server.log.push(`put ${route.request().postData()}`);
    await (server.put?.(route) ?? route.fulfill({ status: 200 }));
  });
  await page.route('**/api/files/*/complete', async (route) => {
    server.log.push('complete');
    await route.fulfill({ json: { status: 'ready' } });
  });
  return server;
}
const capture = (page: Page, id: string, ...texts: string[]) => page.evaluate(async ([who, record, files]) => {
  const store = await offline.LocalStore.open(who);
  await offline.capture(store, 'transaction.create', { id: record }, [], files.map((text) => ({ name: 'Factura.pdf', type: 'application/pdf' as const, bytes: new TextEncoder().encode(text).buffer })));
  store.close();
}, [ana, id, texts] as const);
const start = (page: Page) => page.evaluate(async (who) => {
  const store = await offline.LocalStore.open(who);
  const states: string[] = [];
  Object.assign(globalThis, { states, syncing: offline.startSync(store, (state) => states.push(state)) });
}, ana);
const state = (page: Page) => expect.poll(() => page.evaluate(() => (globalThis as unknown as { states: string[] }).states.at(-1)));
const again = (page: Page) => page.evaluate(() => (globalThis as unknown as { syncing: { now: () => void } }).syncing.now());
const photos = (page: Page) => page.evaluate(async (who) => {
  const store = await offline.LocalStore.open(who);
  const kept = (await offline.listPhotos(store)).map(({ transaction_id, error }) => [transaction_id, error ?? null]);
  store.close();
  return kept;
}, ana);

test('the record goes first, and its photo leaves the phone only when the server has it', async ({ page }) => {
  await openPhone(page);
  const server = await serve(page);
  await capture(page, 'one', 'ticket');
  server.put = (route) => route.abort();
  await start(page);
  await state(page).toBe('offline');
  expect(server.log).toEqual(['record one', 'ask one', 'put ticket']);
  expect(await photos(page)).toEqual([['one', null]]);

  // The app closes and opens: the same file goes on, with the same id.
  await page.reload();
  await loadOffline(page);
  server.put = undefined;
  await start(page);
  await state(page).toBe('synced');
  expect(server.log.slice(3)).toEqual(['ask one', 'put ticket', 'complete']);
  expect([...server.files.values()]).toEqual([expect.objectContaining({ size: 6, sha256: '14069429150abcbf244c4c2fb2c4c46a49c93ca9457263ecd9ebb176de3a58bb' })]);
  expect(await photos(page)).toEqual([]);
});

for (const [status, code, message] of [[422, 'VALIDATION_FAILED', 'La imagen está dañada.'], [402, 'SUBSCRIPTION_READ_ONLY', 'Tu plan terminó.']] as const) test(`a photo refused with ${status} waits with its reason without stopping the rest, and can be sent again`, async ({ page }) => {
  await openPhone(page);
  const server = await serve(page);
  await capture(page, 'bad', 'a');
  await capture(page, 'good', 'b');
  server.ask = (route, file) => (file.transaction_id === 'bad' ? route.fulfill({ status, json: { error: { code, message } } }) : undefined);
  await start(page);
  await state(page).toBe('synced');
  expect(await photos(page)).toEqual([['bad', message]]);
  server.ask = (route, file) => route.fulfill({ json: { id: file.id, status: 'ready' } });
  await page.evaluate(async (who) => {
    const store = await offline.LocalStore.open(who);
    await offline.markPhoto(store, (await offline.listPhotos(store))[0]!.id);
    store.close();
  }, ana);
  await again(page);
  await expect.poll(() => photos(page)).toEqual([]);
});

test('the photo of a refused record waits with it', async ({ page }) => {
  await openPhone(page);
  const server = await serve(page);
  server.refuses = 'one';
  await capture(page, 'one', 'ticket');
  await start(page);
  await state(page).toBe('synced');
  expect(server.log).toEqual(['record one']);
  expect(await photos(page)).toEqual([['one', null]]);
});

test('discarding a capture also forgets its photos, and those of the rest stay', async ({ page }) => {
  await openPhone(page);
  await capture(page, 'one', 'a', 'b');
  await capture(page, 'two', 'c');
  await page.evaluate(async (who) => {
    const store = await offline.LocalStore.open(who);
    await offline.discard(store, (await offline.listQueue(store))[0]!.id);
    store.close();
  }, ana);
  expect(await photos(page)).toEqual([['two', null]]);
});

test('a new capture goes before the next photo', async ({ page }) => {
  await openPhone(page);
  const server = await serve(page);
  await capture(page, 'one', 'a', 'b');
  server.put = async (route) => {
    server.put = undefined;
    await capture(page, 'two');
    await again(page);
    await route.fulfill({ status: 200 });
  };
  await start(page);
  await expect.poll(() => server.log.filter((one) => one === 'complete').length).toBe(2);
  expect(server.log.map((one) => one.split(' ')[0] + (one.startsWith('record') ? one.slice(6) : ''))).toEqual(['record one', 'ask', 'put', 'complete', 'record two', 'ask', 'put', 'complete']);
});

test('photos of the gallery wait without a signal and arrive with what they show', async ({ page }) => {
  await openPhone(page);
  const server = await serve(page);
  const add = (type: 'image/jpeg' | 'application/pdf', details: Photos.Details) => page.evaluate(async ([who, kind, shown]) => {
    const store = await offline.LocalStore.open(who);
    const problem = await offline.addToGallery(store, 'casa', [{ name: 'obra', type: kind, bytes: new ArrayBuffer(8), captured_at: '2026-01-25T16:10:00Z' }], shown).then(() => null, (error) => (error instanceof offline.FileProblem ? error.message : String(error)));
    store.close();
    return problem;
  }, [ana, type, details] as const);
  expect(await add('application/pdf', {})).toBe('Aquí solo se admiten fotos.');
  expect(await add('image/jpeg', { place: 'a'.repeat(201) })).toBe('Escribe hasta 200 letras.');
  expect(await add('image/jpeg', { description: ' Cimbra de losa ', place: ' ', budget_category_id: 'muros' })).toBeNull();
  server.put = (route) => route.abort();
  await start(page);
  await state(page).toBe('offline');
  expect(await photos(page)).toHaveLength(1);
  server.put = undefined;
  await again(page);
  await state(page).toBe('synced');
  expect([...server.files.values()]).toEqual([{ id: expect.any(String), project_id: 'casa', name: 'obra', type: 'image/jpeg', size: 8, sha256: expect.any(String), captured_at: '2026-01-25T16:10:00Z', description: 'Cimbra de losa', budget_category_id: 'muros' }]);
  expect(await photos(page)).toEqual([]);
});

test('a photo does not go up with the account that another tab opened', async ({ page }) => {
  await openPhone(page);
  const server = await serve(page);
  const accounts: (string | undefined)[] = [];
  server.ask = (route) => {
    accounts.push(route.request().headers()['x-account']);
    return route.fulfill({ status: 409, json: { error: { code: 'NO_ACTIVE_ORGANIZATION', message: 'Los datos de este teléfono son de otra cuenta.' } } });
  };
  await capture(page, 'one', 'ticket');
  await start(page);
  await state(page).toBe('other_account');
  expect(accounts).toEqual([`${ana.userId}/${ana.organizationId}`]);
  expect(await photos(page)).toEqual([['one', null]]);
});
