import { readOnlySince } from '@/core/billing/application/ended';
import { AppError } from '@/core/shared/errors';
import type { Person } from '@/core/shared/permissions';
import { findMembership, findStanding } from '@/db/access';
import { database, type Database } from '@/db/client';
import { billingProvider } from '@/lib/server/billing';
import { identify } from '@/lib/server/log';

/** What the session says: who is asking and in which company. It never says the role. */
export type Identity = { userId: string; organizationId: string | null; sessionId?: string };
export type AuthContext = Person & { userId: string; organizationId: string; memberId: string; /** The one that is asking: what a phone turns on ends with it. */ sessionId?: string };

/** Reads the membership on every request, so a revoked person loses access on the next one. `account` is the one whose data a phone keeps. */
export async function getAuthContext(identity: Identity | null, db: Database = database(), account?: { user_id: unknown; organization_id: unknown }): Promise<AuthContext> {
  if (!identity) throw new AppError('UNAUTHENTICATED', 'Inicia sesión para continuar.');
  const { userId, organizationId, sessionId } = identity;
  identify({ user_id: userId });
  // An erased company leaves its id in the sessions that were open.
  const standing = organizationId ? await findStanding(db, organizationId) : undefined;
  if (!organizationId || !standing) throw new AppError('NO_ACTIVE_ORGANIZATION', 'Elige una empresa para continuar.');
  identify({ organization_id: organizationId });
  // Before the membership: a phone that hears of an ended access erases its data, and it must be its own.
  if (account && (account.user_id !== userId || account.organization_id !== organizationId)) throw new AppError('FORBIDDEN', 'Los datos de este teléfono son de otra cuenta. Entra con ella para sincronizarlos.');
  const member = await findMembership(db, organizationId, userId);
  if (member?.status === 'revoked') throw new AppError('MEMBERSHIP_REVOKED', 'Tu acceso a esta empresa terminó.');
  if (member?.status !== 'active') throw new AppError('FORBIDDEN', 'No tienes acceso a esta empresa.');
  const { erasing_since: erasingSince } = standing;
  const since = erasingSince ?? readOnlySince(member.subscription, new Date());
  return { userId, organizationId, ...(sessionId && { sessionId }), memberId: member.id, role: member.role, projectIds: member.projectIds, readOnlySince: since, ...(erasingSince && { isBeingErased: true }), ...(since && billingProvider() && { canHire: true }) };
}
