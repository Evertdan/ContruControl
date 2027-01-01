import { type Account, request, type LocalStore } from './store.ts';

/** What `GET /api/dashboard` answers, as far as the phone needs to know. */
export type Dashboard = { user_id: string; organization_id: string; generated_at: string };
export type Shown<T> = { data: T; /** Without a signal: `generated_at` says when it was true. */ isSaved: boolean };
const key = 'dashboard';
/** What was asked before knowing who entered, with the value of `readRestarts` from before asking it. */
export type Ahead<T> = { restarts: number | undefined; data: T };
/** How many times the download started again, because what this person can see changed. */
export const readRestarts = (store: LocalStore): Promise<number | undefined> => store.read(['meta'], (stores) => request(stores('meta').get('restarts')));
/** An answer of another person or company is not for this screen. */
const isOwn = ({ userId, organizationId }: Account, one: Dashboard): boolean => one.user_id === userId && one.organization_id === organizationId;

/** The start with the latest data or, without a signal, with the last one that arrived. Only the start itself is kept, not each filter. If `ahead` failed or is of somebody else, it asks again, all in the same 15 seconds. */
export async function loadDashboard<T extends Dashboard>(store: LocalStore, query: Record<string, string> = {}, ahead?: Promise<Ahead<T> | undefined>): Promise<Shown<T> | undefined> {
  const asked = String(new URLSearchParams(query));
  const isStart = asked === '';
  const signal = AbortSignal.timeout(15_000);
  let before: number | undefined;
  let data: T;
  const first = await Promise.race([ahead, new Promise<undefined>((resolve) => { signal.addEventListener('abort', () => resolve(undefined)); })]);
  if (first && isOwn(store.account, first.data)) ({ restarts: before, data } = first);
  else {
    before = await readRestarts(store);
    let answer: Response;
    try {
      answer = await fetch(`/api/dashboard${isStart ? '' : `?${asked}`}`, { cache: 'no-store', signal });
      data = await answer.json() as T;
      if (answer.status >= 500) throw new Error(`HTTP ${answer.status}`);
    } catch {
      const saved: T | undefined = isStart ? await store.read(['meta'], (stores) => request(stores('meta').get(key))) : undefined;
      return saved && { data: saved, isSaved: true };
    }
    // The session ended or is of somebody else: neither the answer nor what was saved is for this screen.
    if (!answer.ok || !isOwn(store.account, data)) return undefined;
  }
  // If the access changed while the answer was on its way, it may have what this person no longer sees.
  // Nobody waits for the phone to write it, which takes long in a busy one: what reads it later waits for this by itself. Without room, it is only not kept.
  if (isStart) store.write(['meta'], async (stores) => { if ((await request(stores('meta').get('restarts'))) === before) await request(stores('meta').put(data, key)); }).catch(() => {});
  return { data, isSaved: false };
}

/** Whether there is something to show without a signal. A download that starts again erases it. */
export const isStartKept = (store: LocalStore): Promise<boolean> => store.read(['meta'], async (stores) => (await request(stores('meta').get(key))) !== undefined);
