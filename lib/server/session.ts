import { headers } from 'next/headers';
import { auth } from './auth.ts';

/** Who is asking, according to the session. It reads the base every time, so a closed session ends at once. */
export async function currentIdentity(): Promise<{ userId: string; organizationId: string | null; sessionId?: string } | null> {
  const found = await auth().api.getSession({ headers: await headers() });
  return found && { userId: found.user.id, organizationId: found.session.activeOrganizationId ?? null, sessionId: found.session.id };
}
