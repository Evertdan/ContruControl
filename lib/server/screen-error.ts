import { setTimeout } from 'node:timers/promises';
import { quietly } from './auth.ts';
import { withContext } from './log.ts';
import { reportError } from './monitor.ts';
import { currentIdentity } from './session.ts';

const LIMIT_MS = 3000; // nobody waits for it, and the first read after starting is slow
let reading = 0;

/** Who had the error, by the cookie of the request. Nobody when it cannot be known soon: the base may be what failed. */
async function whoHadIt(cookie: string | undefined) {
  if (!cookie || reading >= 3) return null; // during a burst, the base has enough to do
  reading += 1;
  const read = quietly(async () => currentIdentity(new Headers({ cookie }))).catch(() => null).finally(() => (reading -= 1));
  return Promise.race([read, setTimeout(LIMIT_MS, null, { ref: false })]);
}

/** Reports the error of a screen with the ids of the person and the company. `route` is the pattern, never the real address. */
export async function reportScreenError(error: unknown, route: string, cookie: string | undefined): Promise<void> {
  const who = await whoHadIt(cookie);
  withContext({ request_id: crypto.randomUUID(), route, user_id: who?.userId, organization_id: who?.organizationId ?? undefined }, () => reportError(error));
}
