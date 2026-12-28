import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorizeProject } from '@/core/shared/permissions';
import { lineCosts, linesMoney, type LineMoney } from '@/db/budget';
import { database, type Database } from '@/db/client';
import { findProject } from '@/db/projects';
import { withOrganization } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { lineStatus } from '../domain/budget-line';

const filters = z.object({ line: z.union([z.literal('none'), z.uuid().toLowerCase()]).optional() });
const complete = (line: LineMoney) => {
  const available_cents = line.budget_cents - line.spent_cents - line.committed_cents;
  return { ...line, available_cents, status: lineStatus(line) };
};

/**
 * What each line of the budget was expected to cost, what it already cost and what is ordered. What has no
 * line goes last, so the lines always add up to the project. `line` asks for one, with its latest costs.
 */
export async function getBudgetReport(person: AuthContext, asked: string, query: URLSearchParams, db: Database = database()) {
  const id = asked.toLowerCase();
  authorizeProject(person, 'project.read_costs', id);
  const { line } = readFields(filters, Object.fromEntries(query), 'No pudimos leer este reporte. Vuelve a abrirlo.');
  return withOrganization(db, person.organizationId, async (tx) => {
    const { name } = await findProject(tx, id);
    const lines = await linesMoney(tx, id);
    if (line) {
      const found = lines.find((one) => one.id === (line === 'none' ? null : line));
      if (!found) throw new AppError('NOT_FOUND', 'No encontramos esta partida.');
      return { project: { id, name }, line: complete(found), latest: await lineCosts(tx, id, found.id) };
    }
    const total = (field: 'budget_cents' | 'spent_cents' | 'committed_cents') => lines.reduce((sum, one) => sum + one[field], 0);
    const { id: _, name: __, ...totals } = complete({ id: null, name: '', budget_cents: total('budget_cents'), spent_cents: total('spent_cents'), committed_cents: total('committed_cents') });
    return { project: { id, name }, lines: lines.map(complete), totals };
  });
}
