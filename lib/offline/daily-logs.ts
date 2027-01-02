import { isSameEntry, maxPhotos, type Entry, type LastChange, type LogType, type Weather } from '@/core/daily-logs/domain/daily-log';
import { readList } from './attendance.ts';
import { addPhotos, FileProblem, type Photo, type Prepared } from './photos.ts';
import { closing, correct, type Queued } from './queue.ts';
import { request, type LocalStore, type Stores } from './store.ts';

type SavedEntry = Entry & { version: number; author: string | null };
export type Note = { id: string; body: string; author?: string | null; created_at: string };
type General = { weather: Weather | null; workers_present: number | null };
export type SavedLog = { id: string; version: number; project_id: string; type: LogType; log_date: string; weather: Weather; workers_present: number; status: 'draft' | 'closed'; entries: SavedEntry[]; photos?: { id: string; status?: string }[]; folio?: string | null; closer?: string | null; closed_at?: string | null; notes?: Note[] };
type Payload = General & { id: string; version: number | null; project_id: string; type: LogType; log_date: string; entries: (Entry & { version: number | null })[]; removed: { id: string; version: number }[] };
export type Captured = Queued & { payload: Payload };
/** The daily log is found by its project and day. The other kinds can be several, so each one needs its id. */
export type LogOf = { projectId: string; date: string } & ({ type: 'daily' } | { type: Exclude<LogType, 'daily'>; id: string });
export type ShownLog = General & { id: string | null; status: SavedLog['status']; /** How many the list of the day has at work. */ present: number; entries: (Entry & { author?: string | null })[] };

export const type = 'daily_log.upsert';
export const isOf = (one: Pick<SavedLog, 'id' | 'project_id' | 'type' | 'log_date'>, log: LogOf) => one.project_id === log.projectId && one.log_date === log.date && one.type === log.type && (log.type === 'daily' || one.id === log.id);
export const queued = async (stores: Stores, log: LogOf): Promise<Captured | undefined> => ((await request(stores('outbox').getAll())) as Captured[]).find((one) => one.type === type && isOf(one.payload, log));
export const downloaded = async (stores: Stores, log: LogOf): Promise<SavedLog | undefined> =>
  ((await request(stores('records').index('project').getAll(log.projectId))) as { type: string; record: unknown }[]).filter((one) => one.type === 'daily_log').map(({ record }) => record as SavedLog).find((one) => isOf(one, log));

export class LogProblem extends Error {}
/** Nothing changes in a log that is closed, or that this phone will close. */
async function checkOpen(stores: Stores, log: LogOf, saved?: SavedLog) {
  if (saved?.status === 'closed') throw new LogProblem('Esta bitácora ya se cerró. Agrega lo que falta como nota aclaratoria.');
  const queue: Queued[] = await request(stores('outbox').getAll());
  if (queue.some((one) => one.type === closing && isOf((one as Captured).payload, log))) throw new LogProblem('Esta bitácora está por cerrarse. Cancela el cierre para cambiarla.');
}

/** A log as this phone knows it: what the server has, with what was captured here on top. */
export async function readLog(store: LocalStore, log: LogOf): Promise<ShownLog> {
  const list = await readList(store, log);
  return store.read(['records', 'outbox'], async (stores) => {
    const saved = await downloaded(stores, log);
    const mine = (await queued(stores, log))?.payload;
    const removed = new Set(mine?.removed.map(({ id }) => id));
    const entries = new Map<string, ShownLog['entries'][number]>(saved?.entries.filter(({ id }) => !removed.has(id)).map((one) => [one.id, one]));
    for (const { version: _, ...one } of mine?.entries ?? []) entries.set(one.id, { ...one, author: entries.get(one.id)?.author });
    return {
      id: saved?.id ?? mine?.id ?? null, status: saved?.status ?? 'draft', weather: mine?.weather ?? saved?.weather ?? null, workers_present: mine?.workers_present ?? saved?.workers_present ?? null,
      present: list.filter(({ entry }) => entry && entry.day_fraction !== '0').length, entries: [...entries.values()],
    };
  });
}

export type LogChange = { weather?: Weather; workers_present?: number; entries?: Entry[]; removed?: string[] };
/** Adds a change to the capture of this log that is still in the queue, or starts one. It only carries what this person changed. */
export const captureLog = (store: LocalStore, log: LogOf, change: LogChange): Promise<string> =>
  store.write(['records', 'outbox'], async (stores) => {
    const saved = await downloaded(stores, log);
    await checkOpen(stores, log, saved);
    const before = await queued(stores, log);
    const versions = new Map<string, number | null>([...(saved?.entries ?? []), ...(before?.payload.entries ?? []), ...(before?.payload.removed ?? [])].map((one) => [one.id, one.version]));
    const entries = new Map(before?.payload.entries.map((one) => [one.id, one]));
    const removed = new Map(before?.payload.removed.map((one) => [one.id, one]));
    for (const { id, kind, description, payload } of change.entries ?? []) {
      entries.set(id, { id, kind, description, payload, version: versions.get(id) ?? null });
      removed.delete(id);
    }
    // One that is only here may be on its way to the server, so its removal is sent too.
    for (const id of change.removed ?? []) {
      entries.delete(id);
      removed.set(id, { id, version: versions.get(id) ?? 1 });
    }
    const payload: Payload = {
      id: before?.payload.id ?? saved?.id ?? (log.type === 'daily' ? crypto.randomUUID() : log.id), project_id: log.projectId, type: log.type, log_date: log.date,
      // While this person has not touched the general data, what they see is what was downloaded last.
      version: before && (before.payload.weather || before.payload.workers_present !== null) ? before.payload.version : (saved?.version ?? null), weather: change.weather ?? before?.payload.weather ?? null,
      workers_present: change.workers_present ?? before?.payload.workers_present ?? null, entries: [...entries.values()], removed: [...removed.values()],
    };
    if (!payload.weather && !saved) throw new Error('A new log needs its weather');
    if (before) await request(stores('outbox').delete(before.place));
    const id = crypto.randomUUID();
    await request(stores('outbox').add({ id, type, created_at: new Date().toISOString(), depends_on: before?.depends_on ?? [], payload, state: 'pending' } satisfies Omit<Captured, 'place'>));
    return id;
  });

/** `key` is `weather`, `workers_present` or the id of an entry. Without `mine`, this person removed it, and without `author` nobody knows who changed it. */
export type LogDifference = { key: string; mine: string | number | Entry | null; theirs: string | number | SavedEntry; author?: LastChange };
const isConflict = (one: Queued): one is Captured & { current: SavedLog & { /** Missing in what older servers answered. */ authors?: Record<string, LastChange> } } => one.type === type && one.state === 'conflict' && one.current !== undefined;
function clashOf(queue: Queued[], id: string) {
  const clash = queue.find((one) => one.id === id);
  if (!clash || !isConflict(clash)) throw new Error('This log has no conflict');
  return clash;
}

/** What this person and somebody else changed differently. Everything else is kept without asking. */
export function compareLogs(queue: Queued[], id: string): LogDifference[] {
  const { payload, current } = clashOf(queue, id);
  const theirs = new Map(current.entries.map((one) => [one.id, one]));
  const general = (['weather', 'workers_present'] as const).flatMap((key) => (payload.version !== current.version && payload[key] !== null && payload[key] !== current[key] ? [{ key, mine: payload[key], theirs: current[key] }] : []));
  const changed = payload.entries.flatMap(({ version, ...mine }) => {
    const other = theirs.get(mine.id);
    return other && other.version !== version && !isSameEntry(mine, other) ? [{ key: mine.id, mine, theirs: other }] : [];
  });
  const removed = payload.removed.flatMap((one) => { const other = theirs.get(one.id); return other && other.version !== one.version ? [{ key: one.id, mine: null, theirs: other }] : []; });
  return [...general, ...changed, ...removed].map((one) => ({ ...one, author: current.authors?.[one.key] }));
}

/** Sends the log again with the choice for each difference. If somebody changes it once more, it asks again. */
export async function decideLog(store: LocalStore, id: string, choices: Record<string, 'mine' | 'theirs'>): Promise<string> {
  const queue = await store.read(['outbox'], (stores): Promise<Queued[]> => request(stores('outbox').getAll()));
  const differences = compareLogs(queue, id);
  if (differences.some(({ key }) => !choices[key])) throw new Error('Each difference needs a choice');
  const { payload, current } = clashOf(queue, id);
  const lost = new Set(differences.filter(({ key }) => choices[key] === 'theirs').map(({ key }) => key));
  const versions = new Map(current.entries.map((one) => [one.id, one.version]));
  const seen = <One extends { id: string; version: number | null }>(all: One[]) => all.filter((one) => !lost.has(one.id)).map((one) => ({ ...one, version: versions.get(one.id) ?? one.version }));
  return correct(store, id, {
    ...payload, version: current.version, weather: lost.has('weather') ? null : payload.weather, workers_present: lost.has('workers_present') ? null : payload.workers_present,
    entries: seen(payload.entries), removed: seen(payload.removed),
  });
}

/** Keeps photos for a log that was already captured or downloaded. They go up after it. */
export const addLogPhotos = (store: LocalStore, log: LogOf, files: Prepared[]): Promise<void> =>
  store.write(['records', 'outbox', 'blobs'], async (stores) => {
    const saved = await downloaded(stores, log);
    await checkOpen(stores, log, saved);
    // The capture may join the log of another person, and its photos go with it.
    const id = (await queued(stores, log))?.payload.id ?? saved?.id;
    if (!id) throw new Error('The log is saved before its photos');
    const already = new Set(saved?.photos?.filter(({ status }) => status !== 'failed').map((one) => one.id));
    for (const key of await request(stores('blobs').getAllKeys())) {
      const { id: photoId, daily_log_id }: Photo = await request(stores('blobs').get(key));
      if (daily_log_id && (daily_log_id === id || daily_log_id === saved?.id)) already.add(photoId);
    }
    if (already.size + files.length > maxPhotos) throw new FileProblem(`Una bitácora admite hasta ${maxPhotos} fotos.`);
    await addPhotos(stores, { daily_log_id: id }, files);
  });
