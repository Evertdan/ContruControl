import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { flowBetween, owed } from '@/db/finance';
import { withOrganization } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { readFields } from '@/lib/server/fields';
import { monthPeriod, previousPeriod, type Period } from '../domain/period';

const day = z.iso.date().refine((one) => one >= '2000-01-01' && one < '2100-01-01');
const asked = z.object({ from: day.optional(), to: day.optional(), project_id: z.uuid().toLowerCase().optional() });
const badPeriod = (message: string) => new AppError('VALIDATION_FAILED', 'Revisa el periodo.', { to: message });

/** The panel of the company, or of the projects of a manager. Without dates it answers this month. */
export async function getFinanceSummary(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const projectIds = authorize(person, 'income.read') === 'organization' ? undefined : person.projectIds;
  const { from, to, project_id } = readFields(asked, Object.fromEntries(query), 'Revisa el periodo.');
  if (Boolean(from) !== Boolean(to)) throw badPeriod('Elige las dos fechas.');
  if (from && to && from > to) throw badPeriod('La fecha final debe ser igual o posterior a la inicial.');
  return withOrganization(db, person.organizationId, async (tx) => {
    const { today } = await companyDays(tx, person.organizationId, null);
    const period: Period = from && to ? { from, to } : monthPeriod(today);
    const reach = { projectIds, project_id };
    const flow = async (one: Period) => {
      const money = await flowBetween(tx, one.from, one.to, reach);
      return { ...one, ...money, flow_cents: money.cash_in_cents - money.cash_out_cents };
    };
    // One after the other: they share the connection of the transaction.
    const current = await flow(period);
    const previous = await flow(previousPeriod(period));
    return { current, previous, receivable: await owed(tx, 'receivables', today, reach), payable: await owed(tx, 'payables', today, reach) };
  });
}
