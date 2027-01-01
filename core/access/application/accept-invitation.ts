import { AppError } from '@/core/shared/errors';
import { acceptInvitation, lockInvitation } from '@/db/accept-invitation';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { enterOrganization } from '@/db/new-organization';
import { withOrganization } from '@/db/tenant';
import { identify } from '@/lib/server/log';
import { createLimit } from '@/lib/server/rate-limit';
import { readShareToken } from '@/lib/server/share-token';
import type { Identity } from './get-auth-context.ts';
import { roleNames } from './team.ts';

const limit = createLimit(30, 3_600_000);
/** One answer for a link that never existed, expired or was cancelled: it does not say which. */
const invalid = () => new AppError('NOT_FOUND', 'Esta invitación ya no funciona. Pide a tu empresa que te envíe otra.');

/** Joins the company with the invited email and enters it. Accepting again only enters. */
export async function accept(identity: Identity | null, token: string, db: Database = database()): Promise<{ id: string }> {
  if (!identity) throw new AppError('UNAUTHENTICATED', 'Entra o crea tu cuenta para aceptar la invitación.');
  const { userId, sessionId } = identity;
  identify({ user_id: userId });
  limit(userId);
  const link = readShareToken(token);
  if (!link) throw invalid();
  const { organizationId, hash } = link;
  return withOrganization(db, organizationId, async (tx) => {
    const found = await lockInvitation(tx, hash, userId);
    if (!found || found.status === 'revoked') throw invalid();
    if (found.status === 'active') {
      if (!found.is_mine) throw invalid();
    } else {
      if (found.is_expired || found.is_being_erased) throw invalid();
      if (!found.is_for_me) throw new AppError('FORBIDDEN', 'Esta invitación es para otro correo. Cierra la sesión y entra con el correo que la recibió.');
      if (found.has_other) throw new AppError('VALIDATION_FAILED', 'Ya tienes un lugar en esta empresa con otro correo. Pide a tu Admin que lo revise.');
      if (!(await acceptInvitation(tx, found.id, userId))) throw new AppError('UNAUTHENTICATED', 'Entra o crea tu cuenta para aceptar la invitación.'); // erased with their last company
      await recordChange(tx, { organizationId, userId, action: 'team.manage', entityType: 'organization', entityId: organizationId, summary: `Aceptó la invitación como ${roleNames[found.role]}.` });
    }
    if (sessionId) await enterOrganization(tx, sessionId, organizationId);
    return { id: organizationId };
  });
}
