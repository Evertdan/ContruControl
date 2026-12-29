import type { AuthContext } from '@/core/access/application/get-auth-context';
import { authorizeProject, permissions } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { projectMoney } from '@/db/finance';
import { progressOf } from '@/db/progress';
import { projectResults } from '@/db/reports';
import { findProject } from '@/db/projects';
import { withOrganization, type Transaction } from '@/db/tenant';
import { estimatedProfit } from '../domain/profit';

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
    const { status, start_date, execution_days } = await findProject(tx, id);
    const work = { id, status, start_date, execution_days };
    // A resident sees how the work goes, not what it costs or leaves.
    if (!permissions['project.read_costs'][person.role]) return work;
    const { cash_in_cents, cash_out_cents, ...costs } = await readProjectSummary(tx, id);
    return {
      ...work, ...costs,
      available_cents: costs.budget_cents - costs.spent_cents - costs.committed_cents,
      cash: { in_cents: cash_in_cents, out_cents: cash_out_cents, flow_cents: cash_in_cents - cash_out_cents },
    };
  });
}
