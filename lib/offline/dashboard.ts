import { request, type LocalStore } from './store.ts';

/** What `GET /api/dashboard` answers, as far as the phone needs to know. */
export type Dashboard = { user_id: string; organization_id: string; generated_at: string };
export type Shown<T> = { data: T; /** Without a signal: `generated_at` says when it was true. */ isSaved: boolean };
const key = 'dashboard';

/** The start with the latest data or, without a signal, with the last one that arrived. Only the start itself is kept, not each filter. */
export async function loadDashboard<T extends Dashboard>(store: LocalStore, query: Record<string, string> = {}): Promise<Shown<T> | undefined> {
  const asked = String(new URLSearchParams(query));
  const isStart = asked === '';
  const before: number | undefined = await store.read(['meta'], (stores) => request(stores('meta').get('restarts')));
  let answer: Response;
  let data: T;
  try {
    answer = await fetch(`/api/dashboard${isStart ? '' : `?${asked}`}`, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
    data = await answer.json();
    if (answer.status >= 500) throw new Error(`HTTP ${answer.status}`);
  } catch {
    const saved: T | undefined = isStart ? await store.read(['meta'], (stores) => request(stores('meta').get(key))) : undefined;
    return saved && { data: saved, isSaved: true };
  }
  const { userId, organizationId } = store.account;
  // The session ended or is of somebody else: neither the answer nor what was saved is for this screen.
  if (!answer.ok || data.user_id !== userId || data.organization_id !== organizationId) return undefined;
  // If the access changed while the answer was on its way, it may have what this person no longer sees.
  if (isStart) await store.write(['meta'], async (stores) => { if ((await request(stores('meta').get('restarts'))) === before) await request(stores('meta').put(data, key)); });
  return { data, isSaved: false };
}

/** Whether there is something to show without a signal. A download that starts again erases it. */
export const isStartKept = (store: LocalStore): Promise<boolean> => store.read(['meta'], async (stores) => (await request(stores('meta').get(key))) !== undefined);
