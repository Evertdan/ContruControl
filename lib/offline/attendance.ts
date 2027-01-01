import type { Entry, OtherList } from '@/core/people/domain/attendance';
import { hasLaw } from '../../core/people/domain/attendance.ts';
import type { WorkerStatus } from '@/core/people/domain/worker';
import { correct, type Queued } from './queue.ts';
import { request, type LocalStore, type Stores } from './store.ts';

type Worker = { employee_id: string; name: string; category: string; pays_overtime: boolean; /** Missing in what a phone downloaded before, and in who already left the project. */ status?: WorkerStatus };
type SavedDay = Worker & Entry & { project_id: string; work_date: string; is_paid: boolean };
export type Line = Worker & { is_paid: boolean; /** What this phone shows: its own capture, or what the server has. */ entry: Entry | null };
export type ListOf = { projectId: string; date: string };
type Captured = Queued & { payload: { id: string; project_id: string; date: string; reason: string | null; entries: Entry[] } };

const type = 'attendance.upsert';
const entryOf = ({ employee_id, version, day_fraction, overtime_hours, entry_time, exit_time, budget_category_id, is_holiday }: Entry): Entry => ({ employee_id, version, day_fraction, overtime_hours, entry_time, exit_time, budget_category_id, ...(is_holiday !== undefined && { is_holiday }) });
const queued = async (stores: Stores, { projectId, date }: ListOf): Promise<Captured | undefined> =>
  ((await request(stores('outbox').getAll())) as Captured[]).find((one) => one.type === type && one.payload.project_id === projectId && one.payload.date === date);

/** The list of a project and day, as this phone knows it, in order of name. */
export const readList = (store: LocalStore, list: ListOf): Promise<Line[]> =>
  store.read(['records', 'outbox'], async (stores) => {
    const kept: { type: string; record: unknown }[] = await request(stores('records').index('project').getAll(list.projectId));
    const crew = kept.filter((one) => one.type === 'crew').flatMap(({ record }) => (record as { employees: Worker[] }).employees);
    const saved = kept.filter((one) => one.type === 'attendance').map(({ record }) => record as SavedDay).filter(({ work_date }) => work_date === list.date);
    const mine = new Map((await queued(stores, list))?.payload.entries.map((one) => [one.employee_id, one]));
    const lines = new Map<string, Line>();
    for (const { employee_id, name, category, pays_overtime, status } of crew) lines.set(employee_id, { employee_id, name, category, pays_overtime, status, is_paid: false, entry: null });
    // Someone who already left the project is still in the lists of their days.
    for (const one of saved) lines.set(one.employee_id, { ...(lines.get(one.employee_id) ?? { employee_id: one.employee_id, name: one.name, category: one.category, pays_overtime: one.pays_overtime }), is_paid: one.is_paid, entry: entryOf(one) });
    return [...lines.values()].map((line) => ({ ...line, pays_overtime: line.pays_overtime || hasLaw(list.date), entry: mine.get(line.employee_id) ?? line.entry })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  });

export type KnownHours = Pick<Entry, 'employee_id' | 'day_fraction' | 'overtime_hours'> & { project_id: string; date: string };
/** What this phone knows that everybody worked between two dates, in every project. What waits here counts instead of what the server had. */
export const readHours = (store: LocalStore, from: string, to: string): Promise<KnownHours[]> =>
  store.read(['records', 'outbox'], async (stores) => {
    const days = new Map<string, KnownHours>();
    const add = (project_id: string, date: string, { employee_id, day_fraction, overtime_hours }: Entry) => {
      if (date >= from && date <= to) days.set(`${project_id} ${date} ${employee_id}`, { project_id, date, employee_id, day_fraction, overtime_hours });
    };
    const kept: { record: SavedDay }[] = await request(stores('records').getAll(IDBKeyRange.bound(['attendance', ''], ['attendance', '\uffff'])));
    for (const { record } of kept) add(record.project_id, record.work_date, record);
    const waiting = ((await request(stores('outbox').getAll())) as Captured[]).filter((one) => one.type === type);
    for (const { payload } of waiting) for (const entry of payload.entries) add(payload.project_id, payload.date, entry);
    return [...days.values()];
  });

type Choice = Pick<Entry, 'employee_id' | 'day_fraction'> & Partial<Entry>;
/** One touch: a full day for who is active and has nothing marked. Whoever this phone does not know to be active is marked by hand. */
export const everybodyFull = (lines: Line[]): Choice[] => lines.filter(({ entry, status }) => !entry && status === 'active').map(({ employee_id }) => ({ employee_id, day_fraction: '1' }));

const sameDay = 'Cambio del mismo día.';
const localDay = (now: Date) => [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-');

/**
 * Saves the list in the queue. It takes the place of the one of the same day that has not been sent, so
 * the server only gets the last choice of this person for each worker.
 */
export async function captureList(store: LocalStore, list: ListOf, choices: Choice[], reason?: string): Promise<string> {
  const known = new Map((await readList(store, list)).map((line) => [line.employee_id, line.entry]));
  const id = crypto.randomUUID();
  const now = new Date();
  await store.write(['outbox'], async (stores) => {
    const before = await queued(stores, list);
    const entries = new Map(before?.payload.entries.map((one) => [one.employee_id, one]));
    for (const choice of choices) {
      const seen = entries.get(choice.employee_id) ?? known.get(choice.employee_id);
      const complete = { overtime_hours: '0', entry_time: null, exit_time: null, budget_category_id: null, ...seen, ...(choice.day_fraction === '0' && { overtime_hours: '0' }), ...choice };
      entries.set(choice.employee_id, entryOf({ ...complete, version: seen?.version ?? null }));
    }
    if (before) await request(stores('outbox').delete(before.place));
    const payload = {
      id: before?.payload.id ?? crypto.randomUUID(), project_id: list.projectId, date: list.date, entries: [...entries.values()],
      // It may arrive another day, when the server asks why the list changed.
      reason: reason ?? (localDay(now) === list.date ? sameDay : before?.payload.reason === sameDay ? null : (before?.payload.reason ?? null)),
    };
    await request(stores('outbox').add({ id, type, created_at: now.toISOString(), depends_on: [], payload, state: 'pending' } satisfies Omit<Captured, 'place'>));
  });
  return id;
}

export type Difference = { employee_id: string; name: string; mine: Entry; theirs: Entry; author?: OtherList['authors'][string] };
/** Who does not say whether it was a holiday does not disagree: the server keeps what it has. */
const isSame = (mine: Entry, theirs: Entry) => {
  const is_holiday = theirs.is_holiday ?? false;
  return JSON.stringify(entryOf({ ...mine, version: 0, is_holiday: mine.is_holiday ?? is_holiday })) === JSON.stringify(entryOf({ ...theirs, version: 0, is_holiday }));
};
const isConflict = (one: Queued): one is Captured & { current: OtherList } => one.type === type && one.state === 'conflict' && one.current !== undefined;

/** What this person and somebody else saved differently for the same day, and in how many people they agree. Whoever is only in one list is neither. */
export function compareLists(queue: Queued[], id: string): { mine_at: string; differences: Difference[]; equal: number } {
  const clash = queue.find((one) => one.id === id);
  if (!clash || !isConflict(clash)) throw new Error('This list has no conflict');
  const theirs = new Map(clash.current.employees.map((one) => [one.employee_id, one]));
  const differences = clash.payload.entries.flatMap((mine): Difference[] => {
    const { name, saved } = theirs.get(mine.employee_id) ?? {};
    if (!name || !saved || isSame(mine, { ...saved, employee_id: mine.employee_id })) return [];
    return [{ employee_id: mine.employee_id, name, mine, theirs: entryOf({ ...saved, employee_id: mine.employee_id }), author: clash.current.authors[mine.employee_id] }];
  });
  return { mine_at: clash.created_at, differences, equal: clash.payload.entries.filter((mine) => { const saved = theirs.get(mine.employee_id)?.saved; return saved && isSame(mine, { ...saved, employee_id: mine.employee_id }); }).length };
}

/** Sends the list again with the choice for each difference. If somebody changes it once more, it asks again. */
export async function decideList(store: LocalStore, id: string, choices: Record<string, 'mine' | 'theirs'>): Promise<string> {
  const queue = await store.read(['outbox'], (stores): Promise<Queued[]> => request(stores('outbox').getAll()));
  const { differences } = compareLists(queue, id);
  if (differences.some(({ employee_id }) => !choices[employee_id])) throw new Error('Each difference needs a choice');
  const { payload } = queue.find((one) => one.id === id) as Captured;
  const chosen = new Map(differences.map(({ employee_id, mine, theirs }) => [employee_id, choices[employee_id] === 'mine' ? { ...mine, version: theirs.version } : theirs]));
  return correct(store, id, { ...payload, reason: 'Comparó las dos listas.', entries: payload.entries.map((one) => chosen.get(one.employee_id) ?? one) });
}
