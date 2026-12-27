import type { Refusal, Result } from '@/core/sync/domain/protocol';
import { request, type LocalStore, type Stores } from './store.ts';

export type Payload = { id: string } & Record<string, unknown>;
export type Operation = { id: string; type: string; created_at: string; depends_on: string[]; payload: Payload };
export type Queued = Operation & {
  /** The order in which it was captured. */
  place: number;
  state: 'pending' | 'rejected' | 'conflict';
  error?: Refusal;
  /** In a conflict, the record as another person left it. */
  current?: object;
};

const all = (stores: Stores): Promise<Queued[]> => request(stores('outbox').getAll());
const find = async (stores: Stores, id: string): Promise<Queued | undefined> => request(stores('outbox').index('id').get(id));

/** Pasted text can bring characters that the server cannot save: one would stop the whole queue. */
const clean = (payload: Payload): Payload => JSON.parse(JSON.stringify(payload), (_, value) => (typeof value === 'string' ? value.replaceAll('\0', '').toWellFormed() : value));

/** Everything that has not reached the server, in order. */
export const listQueue = (store: LocalStore) => store.read(['outbox'], all);

/** Saves a capture in the phone. When it ends, the person can close the app. */
export async function capture(store: LocalStore, type: string, payload: Payload, dependsOn: string[] = []): Promise<string> {
  const operation: Operation = { id: crypto.randomUUID(), type, created_at: new Date().toISOString(), depends_on: dependsOn, payload: clean(payload) };
  await store.write(['outbox'], (stores) => request(stores('outbox').add({ ...operation, state: 'pending' })));
  return operation.id;
}

/** Sends a refused capture again with other data. It keeps its place and its record; the server sees a new operation. */
export async function correct(store: LocalStore, id: string, payload: Payload): Promise<string> {
  return store.write(['outbox'], async (stores) => {
    const queue = await all(stores);
    const before = queue.find((one) => one.id === id);
    if (!before || before.state === 'pending') throw new Error('Only a refused capture can be corrected');
    const { place, type, created_at, depends_on } = before;
    const next: Queued = { id: crypto.randomUUID(), place, type, created_at, depends_on, payload: clean({ ...payload, id: before.payload.id }), state: 'pending' };
    await request(stores('outbox').put(next));
    for (const one of queue) if (one.depends_on.includes(id)) await request(stores('outbox').put({ ...one, depends_on: one.depends_on.map((need) => (need === id ? next.id : need)) }));
    return next.id;
  });
}

/** This capture and the ones that make no sense without it. */
export function withDependents(queue: Queued[], id: string): Queued[] {
  const lost = new Set([id]);
  // The queue is in order, so what depends on something always comes after it.
  for (const one of queue) if (one.depends_on.some((need) => lost.has(need))) lost.add(one.id);
  return queue.filter((one) => lost.has(one.id));
}

/** Forgets a capture and its dependents. The screen already said which ones and asked. */
export const discard = (store: LocalStore, id: string) =>
  store.write(['outbox'], async (stores) => { for (const { place } of withDependents(await all(stores), id)) await request(stores('outbox').delete(place)); });

/** What can be sent now. A refused capture waits for the person, and so do its dependents. */
export function sendable(queue: Queued[]): Queued[] {
  const waiting = new Set(queue.filter(({ state }) => state !== 'pending').flatMap(({ id }) => withDependents(queue, id).map((one) => one.id)));
  return queue.filter(({ id }) => !waiting.has(id));
}

/** Keeps what the server said. A capture leaves the queue only when the server has it. */
export const saveResults = (store: LocalStore, results: Result[]) =>
  store.write(['outbox'], async (stores) => {
    for (const result of results) {
      const one = await find(stores, result.id);
      if (!one) continue;
      if (result.status === 'applied') await request(stores('outbox').delete(one.place));
      if (result.status === 'rejected') await request(stores('outbox').put({ ...one, state: 'rejected', error: result.error }));
      if (result.status === 'conflict') await request(stores('outbox').put({ ...one, state: 'conflict', current: result.current, error: { code: 'VERSION_CONFLICT', message: result.message } }));
    }
  });
