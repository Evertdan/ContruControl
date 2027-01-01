import { findPhoto, forgetPhoto, markPhoto, ownerOf, photoIds, type Photo } from './photos.ts';
import { correct, discard, listQueue, withDependents, type Queued } from './queue.ts';
import { lastSync } from './records.ts';
import { request, type LocalStore } from './store.ts';

/** Without its content: together they may not fit in the memory of the phone. */
export type WaitingFile = Pick<Photo, 'id' | 'name' | 'type' | 'error'> & { size: number; owner: string; isReceipt: boolean };
export type Pending = { id: string; problem?: string } & ({ operation: Queued; file?: undefined } | { file: WaitingFile; operation?: undefined });
export type Waiting = { items: Pending[]; synced_at: string | undefined };

/** Everything that has not reached the server: first the captures, in order, and then their files. */
export async function listWaiting(store: LocalStore): Promise<Waiting> {
  const items: Pending[] = (await listQueue(store)).map((operation) => ({ id: operation.id, operation, ...(operation.state !== 'pending' && { problem: operation.error?.message ?? 'El servidor no lo aceptó.' }) }));
  for (const id of await photoIds(store)) {
    const photo = await findPhoto(store, id);
    if (!photo) continue;
    const { name, type, error, bytes } = photo;
    items.push({ id, file: { id, name, type, error, size: bytes.byteLength, owner: ownerOf(photo), isReceipt: Boolean(photo.transaction_id) }, ...(error && { problem: error }) });
  }
  return { items, synced_at: await lastSync(store) };
}

/** How many are missing, without reading what they have. */
export const countWaiting = (store: LocalStore): Promise<number> =>
  store.read(['outbox', 'blobs'], async (stores) => (await request(stores('outbox').count())) + (await request(stores('blobs').count())));

/** What is lost together with something: the captures that make no sense without it. */
export const lostWith = (items: Pending[], { id, operation }: Pending): number =>
  operation ? withDependents(items.flatMap((one) => one.operation ?? []), id).length - 1 : 0;

/** Sends again, as it is, what the server refused: the reason may have been solved there. */
export async function retry(store: LocalStore, { id, operation }: Pending): Promise<void> {
  if (operation) await correct(store, id, operation.payload);
  else await markPhoto(store, id);
}

export const forget = (store: LocalStore, { id, operation }: Pending): Promise<unknown> => (operation ? discard(store, id) : forgetPhoto(store, id));

/** Hours that only an admin registers without a project: the server charges them where the machine was that day. */
export async function sendToItsProject(store: LocalStore, { id, operation }: Pending): Promise<void> {
  if (!operation) return;
  const { project_id: _, ...payload } = operation.payload;
  await correct(store, id, payload);
}
