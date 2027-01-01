import { headers } from 'next/headers';
import { auth } from './auth.ts';

/** Who is asking, according to the session. It reads the base every time, so a closed session ends at once. `from` is for who has the request at hand. */
export async function currentIdentity(from?: Headers): Promise<{ userId: string; organizationId: string | null; sessionId?: string } | null> {
  const found = await auth().api.getSession({ headers: from ?? (await headers()) });
  return found && { userId: found.user.id, organizationId: found.session.activeOrganizationId ?? null, sessionId: found.session.id };
}
