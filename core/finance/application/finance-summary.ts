import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { flowBetween, owed } from '@/db/finance';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { readFields } from '@/lib/server/fields';
import { calendarPeriod, monthPeriod, previousPeriod, type Period, type Span } from '../domain/period';

const day = z.iso.date().refine((one) => one >= '2000-01-01' && one < '2100-01-01');
const asked = z.object({ from: day.optional(), to: day.optional(), project_id: z.uuid().toLowerCase().optional() });
const badPeriod = (message: string) => new AppError('VALIDATION_FAILED', 'Revisa el periodo.', { to: message });

/** What came in and out in a period and in the one before, and what is still owed today. */
export async function summarize(tx: Transaction, today: string, period: Period | Span, reach: { projectIds?: string[]; project_id?: string }) {
  const chosen = typeof period === 'string' ? calendarPeriod(period, today) : period;
  const flow = async (one: Period) => {
    const money = await flowBetween(tx, one.from, one.to, reach);
    return { ...one, ...money, flow_cents: money.cash_in_cents - money.cash_out_cents };
  };
  // One after the other: they share the connection of the transaction.
  const current = await flow(chosen);
  const previous = await flow(previousPeriod(chosen));
  return { current, previous, receivable: await owed(tx, 'receivables', today, reach), payable: await owed(tx, 'payables', today, reach) };
}

/** The panel of the company, or of the projects of a manager. Without dates it answers this month. */
export async function getFinanceSummary(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const projectIds = authorize(person, 'income.read') === 'organization' ? undefined : person.projectIds;
  const { from, to, project_id } = readFields(asked, Object.fromEntries(query), 'Revisa el periodo.');
  if (Boolean(from) !== Boolean(to)) throw badPeriod('Elige las dos fechas.');
  if (from && to && from > to) throw badPeriod('La fecha final debe ser igual o posterior a la inicial.');
  return withOrganization(db, person.organizationId, async (tx) => {
    const { today } = await companyDays(tx, person.organizationId, null);
    return summarize(tx, today, from && to ? { from, to } : monthPeriod(today), { projectIds, project_id });
  });
}
