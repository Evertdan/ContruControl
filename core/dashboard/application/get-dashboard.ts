import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { summarize } from '@/core/finance/application/finance-summary';
import { readProjectSummary } from '@/core/finance/application/project-summary';
import { authorize, authorizeProject, permissions, type Action } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { activeProjects, collected, countEquipment, countWorkers, needsAttention, ownExpenses, payrollToPay, siteDays } from '@/db/dashboard';
import { countFleet } from '@/db/equipment';
import { withOrganization } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { readFields } from '@/lib/server/fields';
import { reachIn, watchedBy } from './watched';

const asked = z.object({ period: z.enum(['month', 'quarter', 'year']).default('month'), project_id: z.uuid().toLowerCase().optional() });

/** The start of each role, with what it can see. What is missing is not for the role, so it is null and not zero. */
export async function getDashboard(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  authorize(person, 'dashboard.read');
  const { period, project_id: projectId } = readFields(asked, Object.fromEntries(query), 'Revisa el periodo.');
  if (projectId) authorizeProject(person, 'dashboard.read', projectId);
  const { role, userId, organizationId } = person;
  const reachOf = (action: Action) => reachIn(person, action, projectId);
  const [money, payroll, workers] = [reachOf('dashboard.read_money'), reachOf('payroll.read'), reachOf('worker.read')];
  return withOrganization(db, organizationId, async (tx) => {
    const { today } = await companyDays(tx, organizationId, null);
    const { count, latest } = await activeProjects(tx, reachOf('project.read')!);
    const projects = [];
    for (const project of latest) {
      if (!money) { projects.push({ ...project, money: null }); continue; }
      const { contract_cents, estimated_profit_cents, budget_cents, spent_cents, committed_cents, physical_progress, financial_progress, is_out_of_step } = await readProjectSummary(tx, project.id);
      const collected_cents = await collected(tx, project.id);
      projects.push({ ...project, money: { contract_cents, collected_cents, budget_cents, spent_cents, committed_cents, estimated_profit_cents, physical_progress, financial_progress, is_out_of_step } });
    }
    return {
      // The phone keeps the answer, and only shows it to whom it belongs.
      user_id: userId, organization_id: organizationId, generated_at: new Date().toISOString(), today,
      money: money ? await summarize(tx, today, period, { projectIds: money.projectIds, project_id: projectId }) : null,
      projects: { count, latest: projects },
      people: workers ? { ...(await countWorkers(tx, workers)), payroll_to_pay_cents: payroll ? await payrollToPay(tx, payroll) : null } : null,
      equipment: permissions['equipment.read'][role] === 'organization' ? await countEquipment(tx, projectId) : null,
      fleet: permissions['equipment.read'][role] === 'organization' ? await countFleet(tx, { project_id: projectId }) : null,
      // The start of a resident is the day of the work, with no money but what they spent.
      day: role === 'resident' ? { projects: await siteDays(tx, today, reachOf('attendance.read')!), expenses: await ownExpenses(tx, userId, reachOf('expense.read')!) } : null,
      attention: await needsAttention(tx, watchedBy(person, projectId)),
    };
  });
}
