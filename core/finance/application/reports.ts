import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { clientBalances, flowByCategory, projectResults, type Reach } from '@/db/reports';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { readFields } from '@/lib/server/fields';
import { expenseCategories, incomeCategories } from '../domain/expense';
import { monthPeriod, type Period } from '../domain/period';
import { periodName } from '../domain/period-name';
import { estimatedProfit } from '../domain/profit';

/** How people read the categories and the period of a flow. */
export const categoryNames = { income: incomeCategories, expense: expenseCategories };
export const flowTitle = (period: Period) => `Flujo ${periodName(period)}`;

const day = z.iso.date().refine((one) => one >= '2000-01-01' && one < '2100-01-01');
export const periodFields = z.object({ from: day.optional(), to: day.optional(), project_id: z.uuid().toLowerCase().optional() });
export function checkPeriod({ from, to }: { from?: string | undefined; to?: string | undefined }): Period | undefined {
  if (!from && !to) return undefined;
  if (!from || !to || from > to) throw new AppError('VALIDATION_FAILED', 'Revisa el periodo.', { to: from && to ? 'La fecha final debe ser igual o posterior a la inicial.' : 'Elige las dos fechas.' });
  return { from, to };
}

/** The projects whose money this person sees. */
export const moneyReach = (person: AuthContext, project_id?: string): Reach => ({ projectIds: authorize(person, 'income.read') === 'organization' ? undefined : person.projectIds, project_id });

export async function readFlow(tx: Transaction, period: Period, reach: Reach) {
  const all = await flowByCategory(tx, period.from, period.to, reach);
  const of = (type: 'income' | 'expense') => all.filter((one) => one.type === type).map(({ category, total_cents }) => ({ category, total_cents }));
  const sum = (some: { total_cents: number }[]) => some.reduce((total, one) => total + one.total_cents, 0);
  const [collected, spent] = [of('income'), of('expense')];
  // An advance is money for work still to be done: it goes apart, so nobody takes it as profit.
  return { ...period, cash_in_cents: sum(collected), cash_out_cents: sum(spent), flow_cents: sum(collected) - sum(spent), advances_cents: sum(collected.filter(({ category }) => category === 'advance')), collected, spent };
}

/** The flow of a period by category, and the result that each active project would leave. Without dates, this month. */
export async function getFlowReport(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const { project_id, ...asked } = readFields(periodFields, Object.fromEntries(query), 'Revisa el periodo.');
  const reach = moneyReach(person, project_id);
  const period = checkPeriod(asked);
  return withOrganization(db, person.organizationId, async (tx) => {
    const flow = await readFlow(tx, period ?? monthPeriod((await companyDays(tx, person.organizationId, null)).today), reach);
    const projects = (await projectResults(tx, reach)).map((one) => {
      const profit = estimatedProfit(one);
      return { id: one.id, name: one.name, contract_cents: one.contract_cents, cost_cents: profit === null ? null : one.contract_cents - profit, estimated_profit_cents: profit, margin: profit === null ? null : (profit / one.contract_cents).toFixed(4) };
    });
    return { ...flow, projects };
  });
}

/** What each client agreed, paid and still owes. */
export async function getClientsReport(person: AuthContext, db: Database = database()) {
  const reach = moneyReach(person);
  return withOrganization(db, person.organizationId, async (tx) => ({ data: await clientBalances(tx, reach) }));
}
