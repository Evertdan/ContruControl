import { dec, decimalText } from '../../core/shared/money.ts';
import { addPhotos, type Prepared } from './photos.ts';
import { listQueue, type Queued } from './queue.ts';
import { request, type LocalStore } from './store.ts';

export const type = 'reception.create';
export type Arrived = { order_item_id: string; ok_quantity: string; damaged_quantity?: string; reason?: string | null };
export type Delivery = { order_id: string; items: Arrived[]; notes?: string | null; received_by?: string };
type Captured = Queued & { payload: Delivery & { id: string; received_at: string } };
type Line = { id: string; product_name: string; unit: string; quantity: string; received_quantity: string };
type SavedOrder = { id: string; folio: string; status: string; items: Line[] };
export type Expected = Line & { pending_quantity: string };

const ofOrder = (queue: Queued[], orderId: string) => queue.filter((one): one is Captured => one.type === type && (one as Captured).payload.order_id === orderId);

/** An order as this phone knows it, and what is still missing without what waits here to be sent. A refused delivery takes nothing. */
export async function readExpected(store: LocalStore, orderId: string): Promise<{ order: Omit<SavedOrder, 'items'>; items: Expected[]; waiting: Captured[] } | undefined> {
  const kept = await store.read(['records'], (stores): Promise<{ record: SavedOrder } | undefined> => request(stores('records').get(['purchase_order', orderId])));
  if (!kept) return undefined;
  const waiting = ofOrder(await listQueue(store), orderId);
  const { items, ...order } = kept.record;
  const arrived = waiting.filter(({ state }) => state === 'pending').flatMap(({ payload }) => payload.items);
  return {
    order, waiting,
    items: items.map((line) => {
      const left = arrived.filter((one) => one.order_item_id === line.id).reduce((rest, one) => rest - dec(one.ok_quantity), dec(line.quantity) - dec(line.received_quantity));
      return { ...line, pending_quantity: decimalText(left > 0n ? left : 0n) };
    }),
  };
}

/** Saves what arrived in the phone, with its photos, and answers what waits to be sent. It says the hour of the delivery and not the one of the signal. */
export async function captureReception(store: LocalStore, delivery: Delivery, files: Prepared[] = []): Promise<string> {
  // The form already says it to the person; here it would stop the whole order.
  for (const { ok_quantity, damaged_quantity = '0' } of delivery.items) [ok_quantity, damaged_quantity].forEach((one) => dec(one));
  if (delivery.items.length === 0) throw new Error('A delivery has something');
  const [operation, id, now] = [crypto.randomUUID(), crypto.randomUUID(), new Date().toISOString()];
  await store.write(['outbox', 'blobs'], async (stores) => {
    await request(stores('outbox').add({ id: operation, type, created_at: now, depends_on: [], payload: { ...delivery, id, received_at: now }, state: 'pending' } satisfies Omit<Captured, 'place'>));
    await addPhotos(stores, { reception_id: id }, files);
  });
  return operation;
}
