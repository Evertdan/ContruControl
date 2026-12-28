import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { startStorage } from './storage';

let running: Awaited<ReturnType<typeof startStorage>>;
beforeAll(async () => void (running = await startStorage()));
afterAll(() => running?.stop());

const bytes = new Uint8Array([1, 2, 3, 4]);
const put = (url: string, body: BodyInit, type: string) => fetch(url, { method: 'PUT', body, headers: { 'content-type': type } });

test('an address accepts only the announced size and type', async () => {
  const link = await running.storage.uploadLink('a/one', 'image/png', 4);
  expect(new URL(link).searchParams.get('X-Amz-Expires')).toBe('300');
  expect((await put(link, new Uint8Array(5), 'image/png')).status).toBe(403);
  expect((await put(link, bytes, 'text/html')).status).toBe(403);
  expect((await put(link, bytes, 'image/png')).status).toBe(200);
  expect(await running.storage.read('a/one', 4)).toEqual(bytes);
  expect(await running.storage.read('a/one', 3)).toBeUndefined();
});

test('without its signature a file is private, and only images open in the browser', async () => {
  const { storage } = running;
  await storage.write('a/two', bytes, 'application/pdf');
  const name = 'Factura "50%"\r\nX: 1 ñ.pdf';
  const link = new URL(await storage.downloadLink('a/two', 'application/pdf', name));
  expect(link.searchParams.get('X-Amz-Expires')).toBe('300');
  const answer = await fetch(link);
  expect(new Uint8Array(await answer.arrayBuffer())).toEqual(bytes);
  expect(answer.headers.get('content-type')).toBe('application/pdf');
  expect(answer.headers.get('content-disposition')).toBe("attachment; filename*=UTF-8''Factura%20%2250%25%22%0D%0AX%3A%201%20%C3%B1.pdf");
  const image = await fetch(await storage.downloadLink('a/two', 'image/png', 'x.png'));
  expect(image.headers.get('content-disposition')).toMatch(/^inline;/);
  link.searchParams.set('response-content-type', 'text/html');
  expect((await fetch(link)).status).toBe(403);
  link.search = '';
  expect((await fetch(link)).status).toBe(403);
});

test('a file is written also inside a route, where Next makes each request again', async () => {
  const plain = globalThis.fetch;
  // What Next does in a route: from a Request it keeps the body only as a stream, which has no length.
  const answers: number[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const { method, headers, body, signal } = input instanceof Request ? input : new Request(input, init);
    const answer = await (input instanceof Request ? plain(input.url, { method, headers, body, signal, duplex: 'half' } as RequestInit) : plain(input, init));
    answers.push(answer.status);
    return answer;
  });
  try {
    await running.storage.write('a/four', bytes, 'image/png');
    expect(await running.storage.read('a/four', 4)).toEqual(bytes);
    expect(answers).toEqual([200, 200]);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a busy storage is asked again, three times at most', async () => {
  const [plain, answers] = [globalThis.fetch, [503, 503]];
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => (answers.length ? new Response(null, { status: answers.pop()! }) : plain(input, init)));
  try {
    await running.storage.write('a/five', bytes, 'image/png');
    answers.push(503, 503, 503);
    await expect(running.storage.write('a/five', bytes, 'image/png')).rejects.toThrow('Storage answered 503 to PUT');
  } finally {
    vi.unstubAllGlobals();
  }
  expect(await running.storage.read('a/five', 4)).toEqual(bytes);
});

test('a removed file is not there', async () => {
  const { storage } = running;
  await storage.write('a/three', bytes, 'image/png');
  await storage.remove('a/three');
  await storage.remove('a/three');
  expect(await storage.read('a/three', 4)).toBeUndefined();
});

test('a missing bucket or a strange key is a mistake, not a missing file', async () => {
  const { withoutBucket, storage } = running;
  await expect(withoutBucket.read('a/one', 4)).rejects.toThrow('404');
  await expect(withoutBucket.remove('a/one')).rejects.toThrow('404');
  await expect(withoutBucket.write('a/one', bytes, 'image/png')).rejects.toThrow('404');
  for (const key of ['../other/x', 'a//b', 'a?b', '']) await expect(storage.read(key, 4)).rejects.toThrow('Not a storage key');
});
