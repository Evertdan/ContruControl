import { batchSize, schemaVersion, type Download, type Result } from '@/core/sync/domain/protocol';
import { listQueue, saveResults, sendable, type Queued } from './queue.ts';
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

async function call<T>(path: string, init?: RequestInit): Promise<{ status: number; body: T }> {
  const answer = await fetch(path, { ...init, cache: 'no-store', signal: AbortSignal.timeout(30_000) });
  const body = await answer.json();
  if (answer.ok || answer.status === 410) return { status: answer.status, body };
  const code = body.error?.code;
  if (code === 'MEMBERSHIP_REVOKED') throw new Stopped('revoked');
  if (answer.status === 401) throw new Stopped('signed_out');
  if (answer.status === 426) throw new Stopped('outdated');
  if (code === 'FORBIDDEN' || code === 'NO_ACTIVE_ORGANIZATION') throw new Stopped('other_account');
  throw new Error(`HTTP ${answer.status}`);
}

const deviceId = (store: LocalStore) => store.write(['meta'], async (stores): Promise<string> => {
  const saved = await request(stores('meta').get('device_id'));
  if (!saved) await request(stores('meta').put(crypto.randomUUID(), 'device_id'));
  return saved ?? request(stores('meta').get('device_id'));
});

const asSent = ({ id, type, created_at, depends_on, payload }: Queued) => ({ id, type, created_at, depends_on, payload });
/** Sends the queue in batches. If the answer never arrives, the same operations go again and the server recognizes them. */
async function push(store: LocalStore): Promise<boolean> {
  const { userId: user_id, organizationId: organization_id } = store.account;
  const device_id = await deviceId(store);
  // What could not be saved this time waits for the next one, without stopping the rest.
  const later = new Set<string>();
  for (;;) {
    const batch = sendable(await listQueue(store)).filter(({ id }) => !later.has(id)).slice(0, batchSize);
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
        const complete = await push(store);
        await pull(store);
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
