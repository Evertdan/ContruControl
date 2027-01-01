import { batchSize, schemaVersion, type Download, type Result } from '@/core/sync/domain/protocol';
import { type as log } from './daily-logs.ts';
import { type as expense } from './expenses.ts';
import { type as order } from './orders.ts';
import { closing, listQueue, saveResults, sendable, withDependents, type Queued } from './queue.ts';
import { findPhoto, forgetPhoto, markPhoto, ownerOf, photoIds, type Photo } from './photos.ts';
import { forgetCursor, readCursor, saveDownload, saveProject } from './records.ts';
import { keepStorage } from './space.ts';
import { eraseAccount, request, type LocalStore } from './store.ts';

/**
 * `offline` tries again by itself. `signed_out`, `other_account` and `outdated` need the person, and
 * keep the queue. After `revoked` there is nothing left in the phone.
 */
export type SyncState = 'syncing' | 'synced' | 'offline' | 'signed_out' | 'other_account' | 'outdated' | 'revoked';

/** The server refused the whole request, and trying again the same way will not help. */
class Stopped extends Error {
  readonly state: SyncState;
  constructor(state: SyncState) {
    super(state);
    this.state = state;
  }
}

/** This file will never be accepted as it is. */
class Refused extends Error {}

async function call<T>(path: string, init?: RequestInit): Promise<{ status: number; body: T }> {
  const answer = await fetch(path, { ...init, cache: 'no-store', signal: AbortSignal.timeout(30_000) });
  const body = await answer.json();
  if (answer.ok || answer.status === 410) return { status: answer.status, body };
  const code = body.error?.code;
  if (code === 'MEMBERSHIP_REVOKED') throw new Stopped('revoked');
  if (answer.status === 401) throw new Stopped('signed_out');
  if (answer.status === 426) throw new Stopped('outdated');
  // Only this receipt: the account was already checked when downloading.
  if ((code === 'FORBIDDEN' || code === 'SUBSCRIPTION_READ_ONLY') && path === '/api/files') throw new Refused(body.error.message);
  if (code === 'FORBIDDEN' || code === 'NO_ACTIVE_ORGANIZATION') throw new Stopped('other_account');
  if (code === 'VALIDATION_FAILED' || code === 'NOT_FOUND' || code === 'IDEMPOTENCY_CONFLICT' || code === 'DAILY_LOG_CLOSED') throw new Refused(body.error.message);
  throw new Error(`HTTP ${answer.status}`);
}

const deviceId = (store: LocalStore) => store.write(['meta'], async (stores): Promise<string> => {
  const saved = await request(stores('meta').get('device_id'));
  if (!saved) await request(stores('meta').put(crypto.randomUUID(), 'device_id'));
  return saved ?? request(stores('meta').get('device_id'));
});

const asSent = ({ id, type, created_at, depends_on, payload }: Queued) => ({ id, type, created_at, depends_on, payload });
/** The closings whose log still has photos to send, and what depends on them. A photo that was refused holds nothing. */
async function heldClosings(store: LocalStore, queue: Queued[]): Promise<Set<string>> {
  const closings = queue.filter(({ type }) => type === closing);
  if (closings.length === 0) return new Set();
  const logs = new Set<string>();
  for (const id of await photoIds(store)) {
    const photo = await findPhoto(store, id);
    if (photo && !photo.error) logs.add(ownerOf(photo));
  }
  return new Set(closings.filter(({ payload }) => logs.has(payload.id)).flatMap(({ id }) => withDependents(queue, id).map((one) => one.id)));
}

/** Half of what the server reads. No capture that it accepts weighs this much: a log with its 200 entries full stays under 3 MB. */
export const maxBatchBytes = 5 * 1024 * 1024;
const weight = (one: Queued) => new TextEncoder().encode(JSON.stringify(asSent(one))).length;
/** What goes now, in order. `tooBig` is the first one when it could never go up. */
export function nextBatch(ready: Queued[]): { batch: Queued[]; tooBig?: Queued | undefined } {
  const batch: Queued[] = [];
  let bytes = 0;
  for (const one of ready.slice(0, batchSize)) {
    bytes += weight(one);
    if (bytes > maxBatchBytes) return { batch, tooBig: batch.length === 0 ? one : undefined };
    batch.push(one);
  }
  return { batch };
}

/** Only what the person can really do with it: the rest has no screen where it gets smaller. */
export function tooBigMessage({ type, payload }: Pick<Queued, 'type' | 'payload'>): string {
  if (type === expense) return 'Este gasto es demasiado grande para subirlo. Toca «Corregir gasto» y acorta la descripción.';
  if (type === order) return 'Este pedido es demasiado grande para subirlo. Toca «Revisar pedido» y quita materiales o acorta las notas.';
  // The other kinds of log only open from the server, which does not have this one.
  if (type === log && payload.type === 'daily') return 'Esta bitácora es demasiado grande para subirla. Para acortarla, entra a Bitácoras, toca «Escribir la de hoy» y elige su obra y su fecha.';
  return 'Esta captura es demasiado grande para subirla y aquí no se puede corregir. Si la descartas, se pierde lo que capturaste.';
}

/** Sends the queue in batches. If the answer never arrives, the same operations go again and the server recognizes them. */
async function push(store: LocalStore): Promise<boolean> {
  const { userId: user_id, organizationId: organization_id } = store.account;
  const device_id = await deviceId(store);
  // What could not be saved this time waits for the next one, without stopping the rest.
  const later = new Set<string>();
  for (;;) {
    // The same queue for both, so a closing captured in between waits for the next time.
    const queue = await listQueue(store);
    const held = await heldClosings(store, queue);
    const { batch, tooBig } = nextBatch(sendable(queue).filter(({ id }) => !later.has(id) && !held.has(id)));
    if (tooBig) {
      // It waits for the person, like one that the server refused, and the rest goes on.
      await saveResults(store, [{ id: tooBig.id, status: 'rejected', error: { code: 'VALIDATION_FAILED', message: tooBigMessage(tooBig) } }]);
      continue;
    }
    if (batch.length === 0) return later.size === 0;
    const { body } = await call<{ results: Result[] }>('/api/sync/push', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ device_id, schema_version: schemaVersion, user_id, organization_id, operations: batch.map(asSent) }),
    });
    await saveResults(store, body.results);
    const answered = new Map(body.results.map((one) => [one.id, one.status]));
    for (const { id } of batch) if (!['applied', 'rejected', 'conflict'].includes(answered.get(id)!)) later.add(id);
  }
}

async function pull(store: LocalStore) {
  // The session may have changed in another tab: the server refuses to fill this base with the data of another account.
  const { userId: user_id, organizationId: organization_id } = store.account;
  const ask = (query: Record<string, string>) => call<Download>(`/api/sync/pull?${new URLSearchParams({ user_id, organization_id, ...query })}`);
  for (;;) {
    const cursor = await readCursor(store);
    const { status, body } = await ask(cursor ? { cursor } : {});
    if (status === 410) {
      if (!cursor) throw new Error('A download from the start cannot expire');
      await forgetCursor(store);
      continue;
    }
    for (const id of await saveDownload(store, cursor, body)) await saveProject(store, id, (await ask({ project_id: id })).body);
    if (!body.has_more) return;
  }
}

async function upload({ account }: LocalStore, photo: Photo) {
  const { id, name, type, bytes, error: _, ...details } = photo;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const asked = await call<{ upload?: { url: string; headers: Record<string, string> } }>('/api/files', {
    // The session may have changed in another tab since the last download.
    method: 'POST', headers: { 'content-type': 'application/json', 'x-account': `${account.userId}/${account.organizationId}` }, body: JSON.stringify({ id, name, type, size: bytes.byteLength, sha256, ...details }),
  });
  const target = asked.body.upload;
  if (!target) return; // it had arrived, and only the answer was lost
  const answer = await fetch(target.url, { method: 'PUT', headers: target.headers, body: bytes, signal: AbortSignal.timeout(120_000) });
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
  await call(`/api/files/${id}/complete`, { method: 'POST' });
}

/** Sends the receipts whose movement already arrived. One that fails does not stop the rest, and stays in the phone. A new capture goes before the next one. */
async function sendPhotos(store: LocalStore, isInterrupted: () => boolean): Promise<boolean> {
  let complete = true;
  // Before the queue: a photo captured in between waits for the next time.
  const ids = await photoIds(store);
  const waiting = new Set((await listQueue(store)).filter(({ type }) => type !== closing).map(({ payload }) => payload.id));
  for (const id of ids) {
    if (isInterrupted()) break;
    const photo = await findPhoto(store, id);
    if (!photo || photo.error || waiting.has(ownerOf(photo))) continue;
    try {
      await upload(store, photo);
      await forgetPhoto(store, id);
    } catch (error) {
      if (error instanceof Stopped) throw error;
      if (error instanceof Refused) await markPhoto(store, id, error.message);
      else complete = false;
    }
  }
  return complete;
}

const waits = [5, 15, 60, 300];

/** Sends and downloads while the app is open. `onState` tells the screen what is happening. */
export function startSync(store: LocalStore, onState: (state: SyncState) => void) {
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let [running, again, ended] = [false, false, false];
  const say = (state: SyncState) => { if (!ended) onState(state); };

  async function run() {
    clearTimeout(timer);
    if (ended) return;
    if (running) { again = true; return; }
    running = true;
    again = false;
    let wait = 60_000;
    try {
      // Only one tab works at a time; the others look again soon, for what was captured meanwhile.
      await navigator.locks.request(`sync:${store.name}`, { ifAvailable: true }, async (lock) => {
        if (!lock) { wait = 2000; return; }
        say('syncing');
        const held = await heldClosings(store, await listQueue(store));
        let complete = await push(store);
        await pull(store);
        // The receipts go last: they are heavy, and only the closing of a log waits for them.
        complete = (await sendPhotos(store, () => again)) && complete;
        if (held.size > 0 && complete) {
          complete = await push(store);
          await pull(store);
        }
        if (!complete) throw new Error('The server could not save everything');
        failures = 0;
        say('synced');
      });
    } catch (error) {
      const state = store.erased ? 'revoked' : error instanceof Stopped ? error.state : 'offline';
      if (state === 'revoked' && !store.erased) {
        store.close();
        await eraseAccount(store.account);
      }
      say(state);
      if (state === 'revoked') stop();
      // Many phones that recover the signal together must not all call at once.
      if (state === 'offline') wait = waits[Math.min(failures++, waits.length - 1)]! * 1000 * (0.8 + Math.random() * 0.4);
    } finally {
      running = false;
    }
    if (ended) return;
    if (again) return void run();
    timer = setTimeout(() => (document.visibilityState === 'visible' ? void run() : undefined), wait);
  }

  const now = () => void run();
  const shown = () => { if (document.visibilityState === 'visible') now(); };
  function stop() {
    ended = true;
    clearTimeout(timer);
    window.removeEventListener('online', now);
    document.removeEventListener('visibilitychange', shown);
  }
  window.addEventListener('online', now);
  document.addEventListener('visibilitychange', shown);
  void keepStorage().catch(() => {});
  now();
  return { now, stop };
}
