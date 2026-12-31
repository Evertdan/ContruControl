import type { AuthContext } from '@/core/access/application/get-auth-context';
import { authorizeProject, permissions } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { chargedApart, owed, projectMoney } from '@/db/finance';
import { progressOf } from '@/db/progress';
import { projectResults } from '@/db/reports';
import { findProject } from '@/db/projects';
import { withOrganization, type Transaction } from '@/db/tenant';
import { estimatedProfit } from '../domain/profit';

/** What the client still owes of a project, and what it owes to its suppliers. */
export async function owedOf(tx: Transaction, project_id: string) {
  const [receivable, payable] = [await owed(tx, 'receivables', null, { project_id }), await owed(tx, 'payables', null, { project_id })];
  return { receivable_cents: receivable.total_cents, payable_cents: payable.total_cents };
}

/** The money of a project, with the profit that it would leave and how much of it was done and collected. */
export async function readProjectSummary(tx: Transaction, id: string) {
  const money = await projectMoney(tx, id);
  return { ...money, estimated_profit_cents: estimatedProfit(money), ...(await progressOf(tx, [id])).get(id)! };
}

/** The costs, the profit and the progress of several projects, in as many queries as for one. */
export async function readProjectSummaries(tx: Transaction, projectIds: string[]) {
  const progress = await progressOf(tx, projectIds);
  const results = await projectResults(tx, { projectIds }, true);
  return new Map(results.map(({ id, name: _, ...costs }) => [id, { ...costs, estimated_profit_cents: estimatedProfit(costs), ...progress.get(id)! }]));
}

/** What each of these projects would leave. */
export async function profitsOf(tx: Transaction, projectIds: string[]): Promise<Map<string, number | null>> {
  return new Map((await projectResults(tx, { projectIds }, true)).map((one) => [one.id, estimatedProfit(one)]));
}

/** Flow, cost and estimated profit are three different things, so each one goes with its name. */
export async function getProjectSummary(person: AuthContext, asked: string, db: Database = database()) {
  const id = asked.toLowerCase();
  authorizeProject(person, 'project.read', id);
  return withOrganization(db, person.organizationId, async (tx) => {
    const { status, start_date, execution_days, tax_kind } = await findProject(tx, id);
    const work = { id, status, start_date, execution_days };
    // A resident sees how the work goes, not what it costs or leaves.
    if (!permissions['project.read_costs'][person.role]) return work;
    const { cash_in_cents, cash_out_cents, ...costs } = await readProjectSummary(tx, id);
    return {
      ...work, ...costs, tax_kind, extras_cents: await chargedApart(tx, id),
      // It will not be finished, so there is nothing to estimate: what counts is the money that moved and what is missing.
      ...(status === 'cancelled' && { estimated_profit_cents: null, owed: await owedOf(tx, id) }),
      available_cents: costs.budget_cents - costs.spent_cents - costs.committed_cents,
      cash: { in_cents: cash_in_cents, out_cents: cash_out_cents, flow_cents: cash_in_cents - cash_out_cents },
    };
  });
}
