import { closeProblem, weathers, type Entry } from '@/core/daily-logs/domain/daily-log';
import { measure } from '../../core/shared/measure.ts';
import { downloaded, isOf, LogProblem, queued, readLog, type, type Captured, type LogOf, type Note, type SavedLog } from './daily-logs.ts';
import { movePhotos } from './photos.ts';
import { closing, discard, savedLogOf, type Queued } from './queue.ts';
import { request, type LocalStore, type Stores } from './store.ts';

const writing = 'daily_log.note';
type LogId = Pick<SavedLog, 'id' | 'project_id' | 'type' | 'log_date'>;
type QueuedNote = Queued & { payload: { id: string; body: string; log: LogId } };
const all = (stores: Stores): Promise<Queued[]> => request(stores('outbox').getAll());
const add = (stores: Stores, kind: string, payload: Queued['payload'], dependsOn: string[]) =>
  request(stores('outbox').add({ id: crypto.randomUUID(), type: kind, created_at: new Date().toISOString(), depends_on: dependsOn, payload, state: 'pending' } satisfies Omit<Queued, 'place'>));
const closingOf = (queue: Queued[], log: LogOf) => queue.find((one) => one.type === closing && isOf((one as Captured).payload, log));

/** Closes a log. It goes up after what was captured and its photos, and the server sets the time and the folio. */
export async function captureClosing(store: LocalStore, log: LogOf): Promise<void> {
  const shown = await readLog(store, log);
  const problem = shown.id ? closeProblem(shown.entries) : 'Guarda la bitácora antes de cerrarla.';
  if (problem) throw new LogProblem(problem);
  await store.write(['records', 'outbox'], async (stores) => {
    const [saved, before] = [await downloaded(stores, log), await queued(stores, log)];
    if (saved?.status === 'closed' || closingOf(await all(stores), log)) return;
    const id = before?.payload.id ?? saved?.id;
    // It has just gone up and has not come back yet.
    if (!id) throw new LogProblem('La bitácora se está sincronizando. Intenta de nuevo.');
    await add(stores, closing, { id, project_id: log.projectId, type: log.type, log_date: log.date }, before ? [before.id] : []);
  });
}

/** Opens again a day that this phone had not sent yet. The notes that waited for its closing go with it. */
export async function cancelClosing(store: LocalStore, log: LogOf): Promise<void> {
  const close = closingOf(await store.read(['outbox'], all), log);
  if (!close) throw new LogProblem('Esta bitácora ya se cerró. Agrega lo que falta como nota aclaratoria.');
  await discard(store, close.id);
}

/** The server asks for the same, and a refused note would be one more thing to solve. */
function checkNote(body: string) {
  const { length } = body.trim();
  if (length < 3 || length > 2000) throw new LogProblem('Escribe entre 3 y 2,000 letras.');
}

/** Clarifies a log that is closed, or that this phone will close. */
export const captureNote = (store: LocalStore, log: LogOf, body: string): Promise<void> =>
  store.write(['records', 'outbox'], async (stores) => {
    checkNote(body);
    const [saved, close] = [await downloaded(stores, log), closingOf(await all(stores), log)];
    const id = saved?.status === 'closed' ? saved.id : close?.payload.id;
    if (!id) throw new LogProblem('Esta bitácora sigue abierta. Cámbiala directamente.');
    await add(stores, writing, { id: crypto.randomUUID(), body, log: { id, project_id: log.projectId, type: log.type, log_date: log.date } }, close ? [close.id] : []);
  });

/** Whether it will be closed, and its notes with the ones that wait in this phone. */
export const readClosing = (store: LocalStore, log: LogOf): Promise<{ isClosing: boolean; notes: (Note & { isPending: boolean })[] }> =>
  store.read(['records', 'outbox'], async (stores) => {
    const [saved, queue] = [await downloaded(stores, log), await all(stores)];
    const mine = queue.filter((one): one is QueuedNote => one.type === writing && isOf((one as QueuedNote).payload.log, log));
    return {
      isClosing: saved?.status !== 'closed' && closingOf(queue, log) !== undefined,
      notes: [...(saved?.notes ?? []).map((one) => ({ ...one, isPending: false })), ...mine.map(({ payload, created_at }) => ({ id: payload.id, body: payload.body, created_at, isPending: true }))],
    };
  });

const isLate = (one?: Queued): one is Captured => one?.type === type && one.error?.code === 'DAILY_LOG_CLOSED';
const describe = ({ description, payload }: Entry) => {
  const { progress, location, quantity, unit, resolution } = payload as Record<string, string | undefined>;
  return [description, progress && `${Math.round(Number(progress) * 100)}%`, location, quantity && measure(quantity, unit ?? '').trim(), resolution].filter(Boolean).join(', ');
};

/** What a capture that arrived after the closing says, as the text of a note that the person can change. */
export function suggestNote(late: Queued): string {
  if (!isLate(late)) throw new LogProblem('Esta captura no llegó tarde.');
  const { weather, workers_present, entries, removed } = late.payload;
  const general = [weather && `Clima: ${weathers[weather]}`, workers_present !== null && `En obra: ${workers_present}`, removed.length > 0 && `Registros por quitar: ${removed.length}`];
  return [...general.filter(Boolean), ...entries.map(describe)].join('\n').slice(0, 2000);
}

/** Sends a capture that arrived after the closing as a note. Its photos stay in the phone, because the log takes no more. */
export const sendAsNote = (store: LocalStore, id: string, body: string): Promise<void> =>
  store.write(['records', 'outbox', 'blobs'], async (stores) => {
    checkNote(body);
    const queue = await all(stores);
    const late = queue.find((one) => one.id === id);
    if (!isLate(late)) throw new LogProblem('Esta captura no llegó tarde.');
    const { project_id, type: kind, log_date } = late.payload;
    const log = (await savedLogOf(stores, late)) ?? late.payload.id;
    if (log !== late.payload.id) await movePhotos(stores, late.payload.id, log);
    await request(stores('outbox').delete(late.place));
    // The log is already closed: the closing of this phone is not needed, and its notes do not wait for it.
    const waited = new Set(queue.filter((one) => one.type === closing && one.depends_on.includes(id)).map((one) => one.id));
    for (const one of queue) {
      if (waited.has(one.id)) await request(stores('outbox').delete(one.place));
      else if (one.depends_on.some((need) => waited.has(need))) await request(stores('outbox').put({ ...one, depends_on: one.depends_on.filter((need) => !waited.has(need)) }));
    }
    await add(stores, writing, { id: crypto.randomUUID(), body, log: { id: log, project_id, type: kind, log_date } }, []);
  });
