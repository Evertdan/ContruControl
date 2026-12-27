import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const site = 'https://app.test';
type Answer = (request: { url: string }, options: { signal?: AbortSignal }) => Promise<Response>;

/** Runs public/sw.js with the given network and a start page that says "saved". */
function navigate(path: string, network: Answer) {
  const listeners: Record<string, (event: object) => void> = {};
  const caches = { match: async () => new Response('saved'), open: async () => ({ match: async () => undefined, add: async () => {}, put: async () => {} }), keys: async () => [] };
  const self = { location: new URL(`${site}/sw.js?v=1`), addEventListener: (name: string, listener: (event: object) => void) => { listeners[name] = listener; } };
  runInContext(readFileSync('public/sw.js', 'utf8'), createContext({ self, caches, fetch: network, Response, URL, AbortController, setTimeout, clearTimeout }));
  return new Promise<Response>((resolve) => {
    listeners.fetch!({ request: { url: site + path, method: 'GET', mode: 'navigate' }, waitUntil: () => {}, respondWith: (answer: Promise<Response>) => resolve(answer) });
  });
}
const slow = (delay: number): Answer => (_, { signal }) => new Promise((resolve, reject) => {
  signal?.addEventListener('abort', () => reject(new Error('aborted')));
  setTimeout(() => resolve(new Response('new')), delay);
});
const shown = async (path: string, network: Answer) => {
  const answer = navigate(path, network);
  await vi.advanceTimersByTimeAsync(20_000);
  return (await answer).text();
};

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

test('the start page is the newest one, or the saved one if the server fails or does not answer', async () => {
  expect(await shown('/', slow(7_000))).toBe('new');
  expect(await shown('/', slow(9_000))).toBe('saved');
  expect(await shown('/', async () => new Response('x', { status: 503 }))).toBe('saved');
  expect(await shown('/', async () => { throw new Error('offline'); })).toBe('saved');
});

test('another page takes as long as it needs and shows its own errors', async () => {
  expect(await shown('/estado', slow(9_000))).toBe('new');
  expect(await shown('/estado', async () => new Response('x', { status: 503 }))).toBe('x');
  expect(await shown('/estado', async () => { throw new Error('offline'); })).toBe('saved');
});
