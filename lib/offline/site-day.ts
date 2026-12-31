import { readList } from './attendance.ts';
import { downloaded, type LogOf, queued } from './daily-logs.ts';
import { listQueue } from './queue.ts';
import type { LocalStore } from './store.ts';

export type SiteDay = {
  crew: { expected: number; present: number; /** Null until somebody takes the list. */ absent: string[] | null; /** Who did not work because of a holiday. */ on_holiday: number; isWaiting: boolean };
  log: { id: string; status: 'draft' | 'closed'; isWaiting: boolean } | null;
};

/** How the day of a project goes as this phone knows it, also with what it has not sent. */
export async function readSiteDay(store: LocalStore, day: { projectId: string; date: string }): Promise<SiteDay> {
  const list = await readList(store, day);
  const taken = list.filter(({ entry }) => entry);
  const off = taken.filter(({ entry }) => entry!.day_fraction === '0');
  const absent = off.filter(({ entry }) => !entry!.is_holiday).map(({ name }) => name);
  const isList = (payload: unknown) => { const one = payload as { project_id?: string; date?: string }; return one.project_id === day.projectId && one.date === day.date; };
  const isWaiting = (await listQueue(store)).some((one) => one.type === 'attendance.upsert' && isList(one.payload));
  const log = await store.read(['records', 'outbox'], async (stores): Promise<SiteDay['log']> => {
    const today: LogOf = { ...day, type: 'daily' };
    const [saved, mine] = [await downloaded(stores, today), await queued(stores, today)];
    const id = saved?.id ?? mine?.payload.id;
    return id ? { id, status: saved?.status ?? 'draft', isWaiting: Boolean(mine) } : null;
  });
  return { crew: { expected: list.length, present: taken.length - off.length, absent: taken.length > 0 ? absent : null, on_holiday: off.length - absent.length, isWaiting }, log };
}
