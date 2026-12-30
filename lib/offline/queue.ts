import type { Refusal, Result } from '@/core/sync/domain/protocol';
import { dec, decimalText } from '../../core/shared/money.ts';
import { keepEvent, type as machine } from './equipment.ts';
import { keepMove, type as move } from './inventory.ts';
import { keepClosing, keepExpense, keepList, keepLog, keepNote, keepOrder } from './keep.ts';
import { addPhotos, movePhotos, ownerOf, type Photo, type Prepared } from './photos.ts';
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

/** It waits until the photos of its log arrive, because a closed log takes no more. */
export const closing = 'daily_log.close';

const all = (stores: Stores): Promise<Queued[]> => request(stores('outbox').getAll());
const find = async (stores: Stores, id: string): Promise<Queued | undefined> => request(stores('outbox').index('id').get(id));

/** Pasted text can bring characters that the server cannot save: one would stop the whole queue. */
const clean = (payload: Payload): Payload => JSON.parse(JSON.stringify(payload), (_, value) => (typeof value === 'string' ? value.replaceAll('\0', '').toWellFormed() : value));

/** Everything that has not reached the server, in order. */
export const listQueue = (store: LocalStore) => store.read(['outbox'], all);

/** Saves a capture in the phone, with its receipts. When it ends, the person can close the app. */
export async function capture(store: LocalStore, type: string, payload: Payload, dependsOn: string[] = [], files: Prepared[] = []): Promise<string> {
  const operation: Operation = { id: crypto.randomUUID(), type, created_at: new Date().toISOString(), depends_on: dependsOn, payload: clean(payload) };
  await store.write(['outbox', 'blobs'], async (stores) => {
    await request(stores('outbox').add({ ...operation, state: 'pending' }));
    await addPhotos(stores, { transaction_id: payload.id }, files);
  });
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

type SavedLog = { id: string; type: string; log_date: string };
/** The log of the server that a capture changes, as far as this phone knows. It can have another id if it joined the one of another person. */
export async function savedLogOf(stores: Stores, { payload, current }: Queued): Promise<string | undefined> {
  if (current) return (current as SavedLog).id;
  const kept: { type: string; record: SavedLog }[] = await request(stores('records').index('project').getAll(payload.project_id as string));
  const found = kept.find(({ type, record }) => type === 'daily_log' && (record.id === payload.id || (payload.type === 'daily' && record.type === 'daily' && record.log_date === payload.log_date)));
  return found?.record.id ?? (payload.version === null ? undefined : payload.id);
}

/** Forgets a capture, its dependents and their receipts. The screen already said which ones and asked. */
export const discard = (store: LocalStore, id: string) =>
  store.write(['records', 'outbox', 'blobs'], async (stores) => {
    const lost = withDependents(await all(stores), id);
    const records = new Set<string>();
    for (const one of lost) {
      // The photos belong to the log, not to its closing.
      if (one.type === closing) continue;
      // A log that the server already has keeps its photos: only a change to it is forgotten.
      const log = one.type === 'daily_log.upsert' ? await savedLogOf(stores, one) : undefined;
      if (!log) records.add(one.payload.id);
      else if (log !== one.payload.id) await movePhotos(stores, one.payload.id, log);
    }
    for (const { place } of lost) await request(stores('outbox').delete(place));
    // One by one, because together they may not fit in the memory of the phone.
    for (const key of await request(stores('blobs').getAllKeys())) {
      const photo: Photo = await request(stores('blobs').get(key));
      if (records.has(ownerOf(photo))) await request(stores('blobs').delete(key));
    }
  });

/** What can be sent now. A refused capture waits for the person, and so do its dependents. */
export function sendable(queue: Queued[]): Queued[] {
  const waiting = new Set(queue.filter(({ state }) => state !== 'pending').flatMap(({ id }) => withDependents(queue, id).map((one) => one.id)));
  return queue.filter(({ id }) => !waiting.has(id));
}

type Ordered = { record: { items: { id: string; received_quantity: string }[] } };
/** Until the order comes down again, the phone knows that this has already arrived: nobody captures it twice. */
async function countReceived(stores: Stores, { payload }: Queued) {
  const kept: Ordered | undefined = await request(stores('records').get(['purchase_order', payload.order_id as string]));
  if (!kept) return;
  const arrived = new Map((payload.items as { order_item_id: string; ok_quantity: string }[]).map((one) => [one.order_item_id, one.ok_quantity]));
  const items = kept.record.items.map((line) => ({ ...line, received_quantity: decimalText(dec(line.received_quantity) + dec(arrived.get(line.id) ?? '0')) }));
  await request(stores('records').put({ ...kept, record: { ...kept.record, items } }));
}

/** Keeps what the server said. A capture leaves the queue only when the server has it. */
export const saveResults = (store: LocalStore, results: Result[]) =>
  store.write(['records', 'outbox', 'blobs'], async (stores) => {
    for (const result of results) {
      const one = await find(stores, result.id);
      if (!one) continue;
      if (result.status === 'applied') {
        await request(stores('outbox').delete(one.place));
        // The server already has it: a record that this phone cannot read does not hold the queue.
        try {
          if (one.type === 'reception.create') await countReceived(stores, one);
          if (one.type === move) await keepMove(stores, one);
          if (one.type === machine) await keepEvent(stores, one);
          if (one.type === 'attendance.upsert') await keepList(stores, one);
          if (one.type === 'daily_log.upsert') await keepLog(stores, one, result.record);
          if (one.type === closing) await keepClosing(stores, result.record);
          if (one.type === 'daily_log.note') await keepNote(stores, one, result.record);
          if (one.type === 'transaction.create') await keepExpense(stores, one, store.account.userId);
          if (one.type === 'purchase_order.upsert') await keepOrder(stores, one, result.record);
        } catch { /* The download brings it. If the phone could not write, the whole transaction ends anyway. */ }
        if (one.type === 'daily_log.upsert' && result.record.id !== one.payload.id) {
          await movePhotos(stores, one.payload.id, result.record.id);
          for (const close of await all(stores)) if (close.type === closing && close.payload.id === one.payload.id) await request(stores('outbox').put({ ...close, payload: { ...close.payload, id: result.record.id } }));
        }
      }
      if (result.status === 'rejected') await request(stores('outbox').put({ ...one, state: 'rejected', error: result.error }));
      if (result.status === 'conflict') await request(stores('outbox').put({ ...one, state: 'conflict', current: result.current, error: { code: 'VERSION_CONFLICT', message: result.message } }));
    }
  });
