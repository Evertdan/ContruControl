import type { Queued } from './queue.ts';
import { request, type LocalStore, type Stores } from './store.ts';

/** A line without a price takes the one of the catalog when it arrives. */
export type OrderLine = { id: string; product_id: string; budget_category_id: string | null; quantity: string; unit_price_cents?: number };
export type OrderDraft = { id: string; supplier_id: string; location_id: string; required_date: string | null; notes: string | null; items: OrderLine[] };
type Captured = Queued & { payload: OrderDraft & { version?: number } };
type SavedOrder = OrderDraft & { version: number; status: string };
export const type = 'purchase_order.upsert';

const queued = async (stores: Stores, id: string): Promise<Captured | undefined> =>
  ((await request(stores('outbox').getAll())) as Queued[]).find((one): one is Captured => one.type === type && one.payload.id === id);
const draftOf = ({ id, supplier_id, location_id, required_date, notes, items }: OrderDraft): OrderDraft => ({
  id, supplier_id, location_id, required_date, notes,
  items: items.map((one) => ({ id: one.id, product_id: one.product_id, budget_category_id: one.budget_category_id, quantity: one.quantity, ...(one.unit_price_cents !== undefined && { unit_price_cents: one.unit_price_cents }) })),
});

/** The draft as this phone knows it: its own capture, or what the server has. */
export const readOrder = (store: LocalStore, id: string): Promise<{ draft: OrderDraft; state: Queued['state'] | 'saved' } | undefined> =>
  store.read(['records', 'outbox'], async (stores) => {
    const mine = await queued(stores, id);
    if (mine) return { draft: draftOf(mine.payload), state: mine.state };
    const kept: { record: SavedOrder } | undefined = await request(stores('records').get(['purchase_order', id]));
    return kept && { draft: draftOf(kept.record), state: 'saved' as const };
  });

/** Saves the draft in the queue. It takes the place of the one that has not been sent. */
export async function captureOrder(store: LocalStore, draft: OrderDraft): Promise<string> {
  const id = crypto.randomUUID();
  await store.write(['records', 'outbox'], async (stores) => {
    const before = await queued(stores, draft.id);
    if (before?.state === 'conflict') throw new Error('Decide the conflict first');
    const kept: { record: SavedOrder } | undefined = await request(stores('records').get(['purchase_order', draft.id]));
    const version = before ? before.payload.version : kept?.record.version;
    if (before) await request(stores('outbox').delete(before.place));
    const payload = { ...draftOf(draft), ...(version !== undefined && { version }) };
    await request(stores('outbox').add({ id, type, created_at: new Date().toISOString(), depends_on: [], payload, state: 'pending' } satisfies Omit<Captured, 'place'>));
  });
  return id;
}

/** Somebody saved the same draft first, and theirs stays. This one goes on as another draft. Answers its id. */
export async function keepAsCopy(store: LocalStore, id: string): Promise<string> {
  const copy = crypto.randomUUID();
  await store.write(['outbox'], async (stores) => {
    const mine = await queued(stores, id);
    if (mine?.state !== 'conflict') throw new Error('This order has no conflict');
    // Its lines are other ones: the server already has the first ones in the other order.
    const draft = draftOf(mine.payload);
    const payload = { ...draft, id: copy, items: draft.items.map((one) => ({ ...one, id: crypto.randomUUID() })) };
    await request(stores('outbox').put({ id: crypto.randomUUID(), place: mine.place, type, created_at: mine.created_at, depends_on: [], payload, state: 'pending' } satisfies Captured));
  });
  return copy;
}
