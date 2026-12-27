import { sql, type SQL } from 'drizzle-orm';
import type { Transaction } from './tenant';

/** As text, and 1 is all of it. More was collected than agreed if the second one is above 1. The first one is null in a project without a budget: there is nothing to compare with. */
export type Progress = { physical_progress: string | null; financial_progress: string };

/** What was collected of the contract, without VAT: a rent or another income of the project is not part of it. */
export const collectedOfContract = (projectId: SQL) => sql`(select coalesce(sum(t.subtotal_cents), 0) from transactions t where t.project_id = ${projectId} and t.type = 'income' and t.status = 'approved' and t.category in ('advance', 'estimate', 'settlement'))`;

/** What was done, by the estimates that the client approved, and what was collected of the contract. Both without VAT. */
export async function progressOf(tx: Transaction, projectIds: string[]): Promise<Map<string, Progress>> {
  const { rows } = await tx.execute<Progress & { id: string }>(sql`
    select p.id,
      trim_scale(round((select coalesce(sum(i.quantity * b.unit_price_cents), 0) from estimate_items i join estimates e on e.id = i.estimate_id join budget_items b on b.id = i.budget_item_id where e.project_id = p.id and e.status in ('approved', 'paid'))
        / nullif(planned.cents, 0), 6))::text as physical_progress,
      trim_scale(round(${collectedOfContract(sql`p.id`)}
        / p.contract_cents::numeric, 6))::text as financial_progress
    from projects p, lateral (select sum(b.quantity * b.unit_price_cents) as cents from budget_items b where b.project_id = p.id) planned
    where p.id = any(${sql.param(projectIds)}::uuid[])`);
  return new Map(rows.map(({ id, physical_progress, financial_progress }) => [id, { physical_progress, financial_progress }]));
}
