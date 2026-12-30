import { AppError } from '@/core/shared/errors';
import { findCompany, findProfile } from '@/db/access';
import { database } from '@/db/client';
import { type AuthContext, getAuthContext, type Identity } from './get-auth-context.ts';

/** Who entered and what they may do. Without a chosen company, `organization` is null and the person can still create one. */
export async function describeMe(identity: Identity | null) {
  if (!identity) throw new AppError('UNAUTHENTICATED', 'Inicia sesión para continuar.');
  const db = database();
  const person: AuthContext | null = await getAuthContext(identity, db).catch((error) => {
    if (error instanceof AppError && error.code === 'NO_ACTIVE_ORGANIZATION') return null;
    throw error;
  });
  const profile = await findProfile(db, identity.userId);
  const user_id = identity.userId;
  if (!person) return { user_id, profile, organization: null };
  const { name, timezone, ...limits } = await findCompany(db, person.organizationId);
  return { user_id, profile, organization: { id: person.organizationId, name, role: person.role, project_ids: person.projectIds, read_only_since: person.readOnlySince ?? null, timezone, limits } };
}
