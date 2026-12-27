import { addPhotos, type Prepared } from './photos.ts';
import type { Queued } from './queue.ts';
import { request, type LocalStore, type Stores } from './store.ts';

export const type = 'equipment_event.create';
export type Report = { equipment_id: string; failure_type: 'mechanical' | 'electrical' | 'hydraulic' | 'other'; severity: 'minor' | 'medium' | 'critical'; description: string; occurred_on: string };
type Failure = { id: string; failure_type: string; severity: Report['severity']; description: string; reported_at: string; reported_by: string | null };
type Machine = { id: string; name: string; status: string; project_id: string | null; archived_at: string | null; failures: Failure[] };
type Captured = Queued & { payload: Report & { id: string } };

/** A machine after one more failure. Only a critical one stops it. */
function after(machine: Machine, { payload: { id, equipment_id, failure_type, severity, description }, created_at }: Captured): Machine {
  if (machine.id !== equipment_id || machine.failures.some((one) => one.id === id)) return machine;
  const failure = { id, failure_type, severity, description, reported_at: created_at, reported_by: null };
  return { ...machine, status: severity === 'critical' && machine.status === 'active' ? 'failure' : machine.status, failures: [...machine.failures, failure] };
}

/** The equipment as this phone knows it, with the failures that wait here to be sent. A refused one stops nothing. */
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

/** Saves a failure in the phone, with its photos, which go after it. */
export async function captureFailure(store: LocalStore, report: Report, files: Prepared[] = []): Promise<string> {
  const id = crypto.randomUUID();
  await store.write(['outbox', 'blobs'], async (stores) => {
    await request(stores('outbox').add({ id: crypto.randomUUID(), type, created_at: new Date().toISOString(), depends_on: [], payload: { ...report, id, type: 'failure' }, state: 'pending' } satisfies Omit<Captured, 'place'>));
    await addPhotos(stores, { equipment_event_id: id }, files);
  });
  return id;
}

/** Until the equipment comes down again, the phone knows that this was already reported. */
export async function keepFailure(stores: Stores, one: Queued): Promise<void> {
  const kept: { record: Machine } | undefined = await request(stores('records').get(['equipment', (one as Captured).payload.equipment_id]));
  if (kept) await request(stores('records').put({ ...kept, record: after(kept.record, one as Captured) }));
}
