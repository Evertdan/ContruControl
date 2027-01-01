import { sql, type SQL } from 'drizzle-orm';
import type { Transaction } from './tenant';

/** As text, and 1 is all of it. More was collected than agreed if the second one is above 1. The first one is null in a project without a budget: there is nothing to compare with. */
export type Progress = { physical_progress: string | null; financial_progress: string; /** An active project where both differ more than the company accepts. */ is_out_of_step: boolean };

/** What was collected of the contract, without VAT: a rent or another income of the project is not part of it. */
export const collectedOfContract = (projectId: SQL) => sql`(select coalesce(sum(t.subtotal_cents), 0) from transactions t where t.project_id = ${projectId} and t.type = 'income' and t.status = 'approved' and t.category in ('advance', 'estimate', 'settlement'))`;

/** The tax that the client withheld in the same accounts: it did not come in, but nobody owes it. */
export const withheldOfContract = (projectId: SQL) => sql`(select coalesce(sum(r.withheld_cents), 0) from receivables r where r.project_id = ${projectId} and r.source_type in ('advance', 'estimate'))`;

/** What the client approved of the budget, at its price. Null without a budget. */
export const doneOfBudget = (projectId: SQL) => sql`trim_scale(round((select coalesce(sum(i.quantity * b.unit_price_cents), 0) from estimate_items i join estimates e on e.id = i.estimate_id join budget_items b on b.id = i.budget_item_id where e.project_id = ${projectId} and e.status in ('approved', 'paid'))
  / nullif((select sum(b.quantity * b.unit_price_cents) from budget_items b where b.project_id = ${projectId}), 0), 6))`;

const collectedShare = (projectId: SQL, contract: SQL) => sql`trim_scale(round((${collectedOfContract(projectId)} + ${withheldOfContract(projectId)}) / ${contract}::numeric, 6))`;
/** Both of the project `p`, to read them as `s`. Without `offset 0` the database adds them up again in every place that reads them. */
export const shares = (p: SQL) => sql`(select ${doneOfBudget(sql`${p}.id`)} as done, ${collectedShare(sql`${p}.id`, sql`${p}.contract_cents`)} as collected offset 0)`;
/** Whether they differ more than the limit of the company, in any direction. Without a budget there is nothing to compare. */
export const outOfStep = (p: SQL) => sql`(${p}.status = 'active' and coalesce(abs(s.done - s.collected) > (select progress_gap_alert from organizations where id = ${p}.organization_id), false))`;
/** Both, as a person reads them. */
export const progressText = sql`'Ejecutado ' || round(s.done * 100) || '% · Cobrado ' || round(s.collected * 100) || '%'`;

/** What was done, by the estimates that the client approved, and what was collected of the contract. Both without VAT. */
export async function progressOf(tx: Transaction, projectIds: string[]): Promise<Map<string, Progress>> {
  const { rows } = await tx.execute<Progress & { id: string }>(sql`
    select p.id, s.done::text as physical_progress, s.collected::text as financial_progress, ${outOfStep(sql`p`)} as is_out_of_step
    from projects p cross join lateral ${shares(sql`p`)} s
    where p.id = any(${sql.param(projectIds)}::uuid[])`);
  return new Map(rows.map(({ id, ...progress }) => [id, progress]));
}
