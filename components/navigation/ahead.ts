import { type Ahead, type Dashboard, readRestarts } from '@/lib/offline/dashboard';
import { LocalStore } from '@/lib/offline/store';
import type { Organization } from './member';
import { recall } from './remembered';

/** After this, in milliseconds, what was asked ahead may no longer be true. */
const limit = 10_000;
/** The role and the projects count too: with others, the server would answer something else. */
const nameOf = (userId: string, { id, role, project_ids }: Organization) => JSON.stringify([userId, id, role, project_ids]);
let early: { who: string; at: number; answer: Promise<Ahead<Dashboard> | undefined> } | undefined;

async function ask(userId: string, organizationId: string): Promise<Ahead<Dashboard> | undefined> {
  const store = await LocalStore.open({ userId, organizationId });
  const restarts = await readRestarts(store).finally(() => store.close());
  const answer = await fetch('/api/dashboard', { cache: 'no-store', signal: AbortSignal.timeout(limit) });
  return answer.ok ? { restarts, data: await answer.json() } : undefined;
}

export const forgetStart = () => { early = undefined; };
/** Asks for the start while `/api/me` still answers. Only if the phone remembers somebody: nothing of them is shown, but it says whom to expect. */
export function askStart(): void {
  const me = recall();
  if (me?.organization) early = { who: nameOf(me.user_id, me.organization), at: Date.now(), answer: ask(me.user_id, me.organization.id).catch(() => undefined) };
}
/** What was asked ahead, only once, and only if it is recent and who entered is exactly whom the phone expected. */
export function takeStart<Data extends Dashboard>(userId: string, organization: Organization): Promise<Ahead<Data> | undefined> | undefined {
  const one = early;
  forgetStart();
  return one && Date.now() - one.at < limit && one.who === nameOf(userId, organization) ? one.answer as Promise<Ahead<Data> | undefined> : undefined;
}
