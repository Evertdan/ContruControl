import { sql } from 'drizzle-orm';
import type { Database } from './client';
import type { Transaction } from './tenant';

/** The `LaborRules` of `core/people/domain/labor.ts`, and what only the forms need. */
export type YearlyRules = {
  starts_on: string;
  double_hours: number; triple_hours: number;
  minimum_cents: { general: number; border: number };
  trade_minimum_cents: Record<string, number>;
  /** The most normal hours that a week can have. */
  week_hours: number;
  /** Since when these minimum wages are known. Before `starts_on`, the ones of that year are not published yet. */
  wages_from: string;
};

/** The rules of every year, the same for all companies. A year without wages uses the last known ones, never a guess. */
export async function readLaborRules(db: Database | Transaction): Promise<YearlyRules[]> {
  const { rows } = await db.execute<YearlyRules>(sql`
    select r.starts_on::text as starts_on, r.week_hours, r.double_hours, r.triple_hours, w.starts_on::text as wages_from,
      json_build_object('general', w.general_minimum_cents, 'border', w.border_minimum_cents) as minimum_cents,
      (select coalesce(json_object_agg(trade, minimum_cents), '{}') from labor_trade_minimums where starts_on = w.starts_on) as trade_minimum_cents
    from labor_rules r join lateral (
      select * from labor_rules where starts_on <= r.starts_on and general_minimum_cents is not null order by starts_on desc limit 1) w on true
    order by r.starts_on`);
  return rows;
}
