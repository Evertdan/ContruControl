import { addDays } from '@/core/shared/dates';
import { hoursBetween } from '@/db/attendance';
import { readLaborRules } from '@/db/labor';
import { findWorkWeek } from '@/db/organizations';
import type { Transaction } from '@/db/tenant';
import { type LaborWarning, mondayOf, rulesOn } from '../domain/labor';
import { type WorkedDay, warningsHere } from '../domain/labor-warnings';

/** What to warn about in these days of a project, by worker. The hours of the other projects count, and nothing else of them is told. */
export async function warningsOf(tx: Transaction, organizationId: string, here: (WorkedDay & { employee_id: string })[]): Promise<Map<string, LaborWarning[]>> {
  const limits = await readLaborRules(tx);
  const lawful = here.filter(({ date }) => rulesOn(limits, date));
  if (lawful.length === 0) return new Map();
  const mondays = lawful.map(({ date }) => mondayOf(date)).sort();
  const schedule = await findWorkWeek(tx, organizationId);
  const all = Map.groupBy(await hoursBetween(tx, [...new Set(lawful.map((one) => one.employee_id))], { from: mondays[0]!, to: addDays(mondays.at(-1)!, 6) }), (one) => one.employee_id);
  return new Map([...Map.groupBy(lawful, (one) => one.employee_id)].map(([id, mine]) => [id, warningsHere(all.get(id) ?? [], mine, schedule, limits)]));
}
/** Only whoever has something to warn about says it. */
export const warned = <Worker extends { employee_id: string }>(workers: Worker[], warnings: Map<string, LaborWarning[]>): (Worker & { warnings?: LaborWarning[] })[] =>
  workers.map((one) => { const mine = warnings.get(one.employee_id) ?? []; return { ...one, ...(mine.length > 0 && { warnings: mine }) }; });
