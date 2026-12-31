import type { AuthContext } from '@/core/access/application/get-auth-context';
import { authorize } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { clients, owedByClient, projectsOfClient } from '@/db/clients';
import { progressOf } from '@/db/progress';
import { listQuotes } from '@/db/quotes';
import { findRecord } from '@/db/records';
import { incomeOfClient } from '@/db/reports';
import { withOrganization } from '@/db/tenant';

const latest = 20;
/** Everything of a client in one place. The contract and what was collected of it have no VAT; the accounts and the payments do. */
export async function getClientSummary(person: AuthContext, id: string, db: Database = database()) {
  authorize(person, 'client.read');
  // Every client is visible, but a manager only sees the money of their projects.
  const projectIds = authorize(person, 'income.read') === 'organization' ? undefined : person.projectIds;
  return withOrganization(db, person.organizationId, async (tx) => {
    const { id: clientId } = await findRecord(tx, clients, id);
    const projects = await projectsOfClient(tx, clientId, projectIds);
    const progress = await progressOf(tx, projects.map((project) => project.id));
    const agreed = projects.filter(({ status }) => status !== 'cancelled');
    const sum = (key: 'contract_cents' | 'collected_cents' | 'withheld_cents') => agreed.reduce((total, project) => total + project[key], 0);
    const quotes = (await listQuotes(tx, { limit: latest }, 'all', '', clientId)).slice(0, latest);
    return {
      contract_cents: sum('contract_cents'), collected_cents: sum('collected_cents'), withheld_cents: sum('withheld_cents'), ...(await owedByClient(tx, clientId, projectIds)),
      projects: projects.map((project) => ({ ...project, ...progress.get(project.id) })),
      quotes: quotes.map(({ id: quoteId, folio, project_name, issued_on, status, total_cents }) => ({ id: quoteId, folio, project_name, issued_on, status, total_cents })),
      payments: (await incomeOfClient(tx, clientId, { projectIds })).reverse().slice(0, latest),
    };
  });
}
