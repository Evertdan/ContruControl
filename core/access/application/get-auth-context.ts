import { AppError } from '@/core/shared/errors';
import type { Person } from '@/core/shared/permissions';
import { findMembership, findOrganizationId } from '@/db/access';
import { database, type Database } from '@/db/client';
import { identify } from '@/lib/server/log';

/** What the identity service says: who is asking and in which company. It never says the role. */
export type Identity = { userId: string; clerkOrganizationId: string | null };
export type AuthContext = Person & { userId: string; organizationId: string; memberId: string };

/** Reads the membership on every request, so a revoked person loses access on the next one. */
export async function getAuthContext(identity: Identity | null, db: Database = database()): Promise<AuthContext> {
  if (!identity) throw new AppError('UNAUTHENTICATED', 'Inicia sesión para continuar.');
  const { userId, clerkOrganizationId } = identity;
  identify({ user_id: userId });
  const organizationId = clerkOrganizationId && (await findOrganizationId(db, clerkOrganizationId));
  if (!organizationId) throw new AppError('NO_ACTIVE_ORGANIZATION', 'Elige una empresa para continuar.');
  identify({ organization_id: organizationId });
  const member = await findMembership(db, organizationId, userId);
  if (member?.status === 'revoked') throw new AppError('MEMBERSHIP_REVOKED', 'Tu acceso a esta empresa terminó.');
  if (member?.status !== 'active') throw new AppError('FORBIDDEN', 'No tienes acceso a esta empresa.');
  return { userId, organizationId, memberId: member.id, role: member.role, projectIds: member.projectIds };
}
