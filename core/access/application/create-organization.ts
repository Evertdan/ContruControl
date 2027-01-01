import { z } from 'zod';
import { parseRfc } from '@/core/shared/contact';
import { AppError } from '@/core/shared/errors';
import { checkRegime } from '@/core/shared/tax-regime';
import { recordChange } from '@/db/activity';
import { database } from '@/db/client';
import { addAdmin, enterOrganization, insertOrganization, savedOrganization } from '@/db/new-organization';
import { withOrganization } from '@/db/tenant';
import { optional, parsed, readFields, requiredText, text } from '@/lib/server/fields';
import { identify } from '@/lib/server/log';
import { createLimit } from '@/lib/server/rate-limit';
import type { Identity } from './get-auth-context.ts';

const kinds = ['Casa habitación', 'Comercial', 'Industrial', 'Remodelación'] as const;
const fields = z.strictObject({
  id: z.uuid().toLowerCase(),
  name: requiredText(200),
  rfc: optional(parsed(parseRfc, 'Revisa el RFC: 12 o 13 letras y números.')),
  tax_regime: optional(text(100)).default(null),
  company_type: z.enum(kinds, 'Elige el tipo de obra.'),
  address: optional(text(300)),
});
/** Each company starts its own trial: a few in a day are enough for anybody. */
const several = createLimit(10, 86_400_000);

/**
 * Creates the company with its first Admin and enters it. The trial of 30 days starts with the company.
 * Sending it again with the same `id` creates nothing else.
 */
export async function createOrganization(identity: Identity | null, input: unknown): Promise<{ id: string; name: string; version: number; is_same: boolean }> {
  if (!identity?.sessionId) throw new AppError('UNAUTHENTICATED', 'Inicia sesión para continuar.');
  const { userId, sessionId } = identity;
  identify({ user_id: userId });
  const { id, ...company } = readFields(fields, input, 'Revisa los datos de tu empresa.');
  const wrong = company.tax_regime && checkRegime(company.tax_regime, company.rfc);
  if (wrong) throw new AppError('VALIDATION_FAILED', 'Revisa los datos de tu empresa.', { tax_regime: wrong });
  return withOrganization(database(), id, async (tx) => {
    if (await insertOrganization(tx, { id, ...company })) {
      several(userId); // only the new ones count: trying again does not
      if (!(await addAdmin(tx, id, userId))) throw new AppError('UNAUTHENTICATED', 'Inicia sesión para continuar.'); // erased with their last company
      await recordChange(tx, { organizationId: id, userId, action: 'organization.update', entityType: 'organization', entityId: id, summary: `Creó la empresa ${company.name}.` });
    }
    if (!(await enterOrganization(tx, sessionId, id))) throw new AppError('IDEMPOTENCY_CONFLICT', 'No pudimos crear la empresa. Vuelve a intentarlo.');
    // A second attempt may bring corrections, and what is saved is the first one: the screen must say it.
    return { id, ...(await savedOrganization(tx, { id, ...company })) };
  });
}
