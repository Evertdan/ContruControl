import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { parsePhone, parseRfc } from '@/core/shared/contact';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { checkRegime } from '@/core/shared/tax-regime';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { findOrganization, updateOrganization, type Organization, type OrganizationFields } from '@/db/organizations';
import { withOrganization } from '@/db/tenant';
import { optional, parsed, readFields, requiredText, text } from '@/lib/server/fields';

/** "0.16" is 16%. Up to 6 decimals, as in the database. */
const rate = parsed((value) => (/^(0(\.\d{1,6})?|1(\.0{1,6})?)$/.test(value) ? value.replace(/\.?0+$/, '') || '0' : undefined), 'Escribe un porcentaje de 0 a 100.');
const cents = z.int('Escribe un importe.').nonnegative('Escribe un importe de cero o más.');
const days = 'Escribe de 1 a 365 días.';

/** Every field is required, so what is not sent is never erased. */
const changes = z
  .strictObject({
    version: z.int().positive(),
    name: requiredText(200),
    tax_regime: optional(text(100)),
    rfc: optional(parsed(parseRfc, 'Revisa el RFC: 12 o 13 letras y números.')),
    address: optional(text(300)),
    phone: optional(parsed(parsePhone, 'Escribe los 10 dígitos del teléfono.')),
    document_header_text: optional(text(200)),
    document_footer_text: optional(text(200)),
    document_primary_color: parsed((value) => (/^#[\da-f]{6}$/i.test(value) ? value.toUpperCase() : undefined), 'Elige un color.'),
    tax_rate: rate,
    quote_validity_days: z.int(days).min(1, days).max(365, days),
    progress_gap_alert: rate,
    auto_approve_limit_cents: cents,
    manager_approve_limit_cents: cents,
  })
  .refine((company) => company.manager_approve_limit_cents >= company.auto_approve_limit_cents, {
    path: ['manager_approve_limit_cents'],
    message: 'El límite del gerente no puede ser menor que el automático.',
  });

export async function getOrganization(person: AuthContext, db: Database = database()): Promise<Organization> {
  authorize(person, 'organization.read');
  return withOrganization(db, person.organizationId, (tx) => findOrganization(tx, person.organizationId));
}

/** The new values apply from now on: a quote or project keeps the tax rate it was saved with. */
export async function editOrganization(person: AuthContext, input: unknown, db: Database = database()): Promise<Organization> {
  authorize(person, 'organization.update');
  const { version, ...after } = readFields(changes, input, 'Revisa los datos de la empresa.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const before = await findOrganization(tx, organizationId, true);
    if (before.version !== version) throw new AppError('VERSION_CONFLICT', 'Alguien cambió estos datos. Revisa los actuales.', undefined, before);
    const names = Object.keys(after) as (keyof OrganizationFields)[];
    if (names.every((name) => before[name] === after[name])) return before;
    // What was written before there was a list stays as it is until somebody changes it.
    const isKept = after.tax_regime === before.tax_regime && !/^\d{3}$/.test(after.tax_regime ?? '');
    const wrong = after.tax_regime && !isKept && checkRegime(after.tax_regime, after.rfc);
    if (wrong) throw new AppError('VALIDATION_FAILED', 'Revisa los datos de la empresa.', { tax_regime: wrong });
    await updateOrganization(tx, organizationId, after);
    const saved = Object.fromEntries(names.map((name) => [name, before[name]]));
    await recordChange(tx, { organizationId, userId, action: 'organization.update', entityType: 'organization', entityId: organizationId, summary: 'Cambió los datos de la empresa.', before: saved, after });
    return findOrganization(tx, organizationId);
  });
}
