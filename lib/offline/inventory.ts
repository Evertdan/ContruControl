import type { Queued } from './queue.ts';
import { request, type LocalStore, type Stores } from './store.ts';

export const type = 'stock_movement.create';
type Common = { material_id: string; quantity: string; occurred_on: string; budget_category_id?: string | null };
/** What can be registered without a signal. A count needs it: it compares with what the server says. */
export type Move = Common & ({ type: 'transfer'; from_location_id: string; to_location_id: string; carried_by: string; from_budget_category_id?: string | null } | { type: 'consumption'; location_id: string; notes?: string | null });
/** The line is the last one where it was charged. One saved by an older version does not have it. */
type Level = { location_id: string; quantity: string; minimum_quantity: string | null; budget_category_id?: string | null };
type Material = { id: string; name: string; unit: string; category: string | null; archived_at?: string | null; places: Level[] };
type Captured = Queued & { payload: Move & { id: string } };

const scale = 10_000;
/** Four decimals, like the server. Unlike money, a stock can go below zero. */
const toUnits = (text: string) => { if (!/^-?\d{1,14}(\.\d{1,4})?$/.test(text)) throw new Error('INVALID_DECIMAL'); return Math.round(Number(text) * scale); };
export const stockAfter = (text: string, change: string, sign: 1 | -1) => String((toUnits(text) + sign * toUnits(change)) / scale);

export const isLess = (text: string, than: string) => toUnits(text) < toUnits(than);

/** The stock of a material after one more movement. */
function after(material: Material, move: Move): Material {
  if (material.id !== move.material_id) return material;
  const [from, to] = move.type === 'transfer' ? [move.from_location_id, move.to_location_id] : [move.location_id, undefined];
  const missing = [from, to].filter((id): id is string => id !== undefined && !material.places.some((one) => one.location_id === id)).map((location_id): Level => ({ location_id, quantity: '0', minimum_quantity: null }));
  const places = [...material.places, ...missing].map((one) => (one.location_id === from ? { ...one, quantity: stockAfter(one.quantity, move.quantity, -1) } : one.location_id === to ? { ...one, quantity: stockAfter(one.quantity, move.quantity, 1) } : one));
  return { ...material, places };
}

/** The materials as this phone knows them, with what waits here to be sent. A refused movement moves nothing. */
export async function readMaterials(store: LocalStore): Promise<{ materials: Material[]; waiting: Captured[] }> {
  // Both at once: between two reads, a movement could go from waiting to counted, and be taken twice.
  const { queue, saved } = await store.read(['records', 'outbox'], async (stores) => ({
    queue: (await request(stores('outbox').getAll())) as Queued[],
    saved: ((await request(stores('records').getAll(IDBKeyRange.bound(['material', ''], ['material', '\uffff'])))) as { record: Material }[]).map(({ record }) => record),
  }));
  const waiting = queue.filter((one): one is Captured => one.type === type);
  const pending = waiting.filter(({ state }) => state === 'pending');
  return { waiting, materials: saved.map((one) => pending.reduce((so, { payload }) => after(so, payload), one)) };
}

/** Saves a movement in the phone, and answers what waits to be sent. It says the day when it happened and not the one of the signal. */
export async function captureMove(store: LocalStore, move: Move): Promise<string> {
  // The form already says it to the person; here it would stop the whole list.
  if (toUnits(move.quantity) <= 0) throw new Error('A movement moves something');
  const [operation, id] = [crypto.randomUUID(), crypto.randomUUID()];
  await store.write(['outbox'], (stores) => request(stores('outbox').add({ id: operation, type, created_at: new Date().toISOString(), depends_on: [], payload: { ...move, id }, state: 'pending' } satisfies Omit<Captured, 'place'>)));
  return operation;
}

/** Until the stock comes down again, the phone knows that this already moved. */
export async function keepMove(stores: Stores, { payload }: Queued): Promise<void> {
  const move = payload as unknown as Move;
  const kept: { record: Material } | undefined = await request(stores('records').get(['material', move.material_id]));
  if (kept) await request(stores('records').put({ ...kept, record: after(kept.record, move) }));
}
