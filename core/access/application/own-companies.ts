import { z } from 'zod';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { findProfile } from '@/db/access';
import { database } from '@/db/client';
import { enterOrganization } from '@/db/new-organization';
import { ownCompanies } from '@/db/own-companies';
import { withOrganization } from '@/db/tenant';
import { identify } from '@/lib/server/log';
import type { Identity } from './get-auth-context.ts';

const signedOut = () => new AppError('UNAUTHENTICATED', 'Inicia sesión para continuar.');

/** The companies this person can enter, and which one is open now. */
export async function listCompanies(identity: Identity | null) {
  if (!identity) throw signedOut();
  const { userId, organizationId } = identity;
  identify({ user_id: userId });
  const db = database();
  const companies = await ownCompanies(db, userId, (role) => authorize({ role }, 'project.read') === 'organization');
  return { user_id: userId, name: (await findProfile(db, userId))?.name ?? null, items: companies.map((company) => ({ ...company, current: company.id === organizationId })) };
}

/** From now on the session works in this company. One where the person is not answers as one that does not exist. */
export async function enterCompany(identity: Identity | null, id: string): Promise<{ id: string }> {
  if (!identity) throw signedOut();
  const { userId, sessionId } = identity;
  identify({ user_id: userId });
  const entered = sessionId && z.uuid().safeParse(id).success && (await withOrganization(database(), id, (tx) => enterOrganization(tx, sessionId, id)));
  if (!entered) throw new AppError('NOT_FOUND', 'No encontramos esta empresa.');
  return { id };
}
