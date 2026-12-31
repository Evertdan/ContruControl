import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { readLaborRules } from '@/db/labor';
import { findWorkWeek, updateOrganization, type WorkWeek, type WorkWeekFields } from '@/db/organizations';
import { todayOf } from '@/db/quotes';
import { withOrganization, type Transaction } from '@/db/tenant';
import { decimal, readFields } from '@/lib/server/fields';
import { weekLimits, weekTotal, type WeekLimits } from '../domain/work-week';

const help = 'Escribe de 0 a 24 horas, con hasta 2 decimales.';
const hours = decimal(2, help).refine((text) => Number(text) <= 24, help);

/** Every field is required, so what is not sent is never erased. */
const changes = z.strictObject({
  version: z.int().positive(),
  monday_hours: hours, tuesday_hours: hours, wednesday_hours: hours, thursday_hours: hours, friday_hours: hours, saturday_hours: hours, sunday_hours: hours,
  wage_includes_rest: z.boolean('Elige Sí o No.').nullable(),
  wage_zone: z.enum(['general', 'border'], 'Elige una zona.'),
});

const read = async (tx: Transaction, id: string, lock = false): Promise<WorkWeek & WeekLimits> => ({ ...(await findWorkWeek(tx, id, lock)), ...weekLimits(await readLaborRules(tx), await todayOf(tx, id)) });

export async function getWorkWeek(person: AuthContext, db: Database = database()): Promise<WorkWeek & WeekLimits> {
  authorize(person, 'organization.read');
  return withOrganization(db, person.organizationId, (tx) => read(tx, person.organizationId));
}

/** The payroll uses the answer about the rest from 2027 on, also for the days that nobody has paid yet. */
export async function editWorkWeek(person: AuthContext, input: unknown, db: Database = database()): Promise<WorkWeek & WeekLimits> {
  authorize(person, 'organization.update');
  const { version, ...after } = readFields(changes, input, 'Revisa la jornada.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const before = await read(tx, organizationId, true);
    if (before.version !== version) throw new AppError('VERSION_CONFLICT', 'Alguien cambió estos datos. Revisa los actuales.', undefined, before);
    const names = Object.keys(after) as (keyof WorkWeekFields)[];
    if (names.every((name) => before[name] === after[name])) return before;
    if (before.wage_includes_rest !== null && after.wage_includes_rest === null) throw new AppError('VALIDATION_FAILED', 'Revisa la jornada.', { wage_includes_rest: 'Elige Sí o No.' });
    const [total, { hours: most, year }] = [weekTotal(after)!, before.limit];
    if (total > most) throw new AppError('VALIDATION_FAILED', `Tu semana suma ${total} horas. El máximo de ${year} es de ${most}.`);
    await updateOrganization(tx, organizationId, after);
    const saved = Object.fromEntries(names.map((name) => [name, before[name]]));
    await recordChange(tx, { organizationId, userId, action: 'organization.update', entityType: 'organization', entityId: organizationId, summary: 'Cambió la jornada y el descanso.', before: saved, after });
    return read(tx, organizationId);
  });
}
