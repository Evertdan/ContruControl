import { dec } from '../../core/shared/money.ts';
import { addPhotos, type Prepared } from './photos.ts';
import type { Queued } from './queue.ts';
import { request, type LocalStore, type Stores } from './store.ts';

export const type = 'equipment_event.create';
export type Report = { equipment_id: string; failure_type: 'mechanical' | 'electrical' | 'hydraulic' | 'other'; severity: 'minor' | 'medium' | 'critical'; description: string; occurred_on: string };
/** `meter_start` is what it showed when the work began. One that measures kilometers also says its hours. */
export type Use = { equipment_id: string; meter_start: string; meter_value: string; hours?: string; occurred_on: string; project_id?: string | null; budget_category_id?: string | null };
type Failure = { id: string; failure_type: string; severity: Report['severity']; description: string; reported_at: string; reported_by: string | null };
type Machine = { id: string; name: string; status: string; meter_unit: 'hours' | 'km'; meter_value: string; project_id: string | null; archived_at: string | null; failures: Failure[]; ownership?: 'owned' | 'rented'; /** Only for who sees costs. */ hourly_cost?: { base_cents: number | null } };
type Reported = Queued & { payload: Report & { id: string; type: 'failure' } };
type Captured = Reported | (Queued & { payload: Use & { id: string; type: 'usage' } });
const isFailure = (one: Captured): one is Reported => one.payload.type === 'failure';

/** A machine after what was captured. Its meter only goes up, and only a critical failure stops it. */
function after(machine: Machine, captured: Captured): Machine {
  if (machine.id !== captured.payload.equipment_id) return machine;
  if (!isFailure(captured)) return dec(captured.payload.meter_value) > dec(machine.meter_value) ? { ...machine, meter_value: captured.payload.meter_value } : machine;
  const { payload: { id, failure_type, severity, description }, created_at } = captured;
  if (machine.failures.some((one) => one.id === id)) return machine;
  const failure = { id, failure_type, severity, description, reported_at: created_at, reported_by: null };
  return { ...machine, status: severity === 'critical' && machine.status === 'active' ? 'failure' : machine.status, failures: [...machine.failures, failure] };
}

/** The equipment as this phone knows it, with what waits here to be sent. What was refused changes nothing. */
export async function readFleet(store: LocalStore): Promise<{ equipment: Machine[]; waiting: Captured[] }> {
  // Both at once: between two reads, a failure could go from waiting to saved.
  const { queue, saved } = await store.read(['records', 'outbox'], async (stores) => ({
    queue: (await request(stores('outbox').getAll())) as Queued[],
    saved: ((await request(stores('records').getAll(IDBKeyRange.bound(['equipment', ''], ['equipment', '\uffff'])))) as { record: Machine }[]).map(({ record }) => record),
  }));
  const waiting = queue.filter((one): one is Captured => one.type === type);
  const pending = waiting.filter(({ state }) => state === 'pending');
  return { waiting, equipment: saved.filter((one) => !one.archived_at).map((one) => pending.reduce(after, one)) };
}

/** Answers with the operation, so that the screen can say when it arrives. */
async function keep(store: LocalStore, kind: 'failure' | 'usage', event: Report | Use, files: Prepared[]): Promise<string> {
  const [operation, id] = [crypto.randomUUID(), crypto.randomUUID()];
  await store.write(['outbox', 'blobs'], async (stores) => {
    await request(stores('outbox').add({ id: operation, type, created_at: new Date().toISOString(), depends_on: [], payload: { ...event, id, type: kind }, state: 'pending' } satisfies Omit<Queued, 'place'>));
    await addPhotos(stores, { equipment_event_id: id }, files);
  });
  return operation;
}

/** Saves a failure in the phone, with its photos, which go after it. */
export const captureFailure = (store: LocalStore, report: Report, files: Prepared[] = []): Promise<string> => keep(store, 'failure', report, files);

/** Saves hours of work in the phone, with the photo of the meter. It cannot start before what this phone already knows. */
export async function captureUse(store: LocalStore, use: Use, files: Prepared[] = []): Promise<string> {
  const machine = (await readFleet(store)).equipment.find(({ id }) => id === use.equipment_id);
  if (!machine) throw new Error('This phone does not have that machine');
  if (dec(use.meter_start) < dec(machine.meter_value)) throw new Error(`The meter already showed ${machine.meter_value}`);
  if (dec(use.meter_value) <= dec(use.meter_start)) throw new Error('The meter only goes up');
  if (machine.meter_unit === 'km' && !(use.hours && dec(use.hours) > 0n)) throw new Error('One that measures kilometers says its hours');
  // It is charged where it was, even if the machine moves before this is sent.
  return keep(store, 'usage', { project_id: machine.project_id, ...use }, files);
}

/** Until the equipment comes down again, the phone knows what was already sent. */
export async function keepEvent(stores: Stores, one: Queued): Promise<void> {
  const kept: { record: Machine } | undefined = await request(stores('records').get(['equipment', (one as Captured).payload.equipment_id]));
  if (kept) await request(stores('records').put({ ...kept, record: after(kept.record, one as Captured) }));
}
