import { sql } from 'drizzle-orm';
import type { Page } from '@/lib/server/page';
import { plain } from './clients';
import type { Kind, Saved } from './records';
import type { Transaction } from './tenant';

export type SimulationFields = { name: string; description: string | null; price_cents: number; target_margin: string; cost_cents: number };
export type SimulationItem = { description: string; unit: string; quantity: string; unit_cost_cents: number };
export type SavedItem = SimulationItem & { total_cents: number };

export const simulations: Kind<SimulationFields> = {
  table: 'cost_simulations',
  entityType: 'simulation',
  action: 'simulator.write',
  fields: ['name', 'description', 'price_cents', 'target_margin', 'cost_cents'],
  columns: sql.raw('id, name, description, price_cents::float8 as price_cents, trim_scale(target_margin)::text as target_margin, cost_cents::float8 as cost_cents, quote_id, version, null::timestamptz as archived_at'),
  messages: { missing: 'No encontramos esta simulación.', duplicate: 'Esa simulación ya existe con otros datos.', changed: 'Alguien cambió esta simulación. Revisa los datos actuales.' },
};

export async function simulationItems(tx: Transaction, id: string): Promise<SavedItem[]> {
  const { rows } = await tx.execute<SavedItem>(sql`
    select description, unit, trim_scale(quantity)::text as quantity, unit_cost_cents::float8 as unit_cost_cents, total_cents::float8 as total_cents from cost_simulation_items where simulation_id = ${id} order by position`);
  return rows;
}

export async function replaceSimulationItems(tx: Transaction, { organizationId, userId }: { organizationId: string; userId: string }, id: string, items: SavedItem[]): Promise<void> {
  await tx.execute(sql`delete from cost_simulation_items where simulation_id = ${id}`);
  await tx.execute(sql`
    insert into cost_simulation_items (id, organization_id, created_by, simulation_id, description, unit, quantity, unit_cost_cents, total_cents, position)
    select gen_random_uuid(), ${organizationId}, ${userId}, ${id}, item->>'description', item->>'unit', (item->>'quantity')::numeric, (item->>'unit_cost_cents')::bigint, (item->>'total_cents')::bigint, position
    from jsonb_array_elements(${JSON.stringify(items)}::jsonb) with ordinality as list(item, position)`);
}

export const deleteSimulation = async (tx: Transaction, id: string): Promise<void> => void (await tx.execute(sql`delete from cost_simulations where id = ${id}`));

export const maxCompared = 20;
export type SavedSimulation = Saved<SimulationFields> & { quote_id: string | null };
export async function listSimulations(tx: Transaction, { after, limit }: Page, { q, ids }: { q: string; ids?: string[] | undefined }): Promise<SavedSimulation[]> {
  const { rows } = await tx.execute<SavedSimulation>(sql`
    select ${simulations.columns} from cost_simulations
    where ${q ? sql`position(${plain(sql`${q}::text`)} in ${plain(sql`name`)}) > 0` : sql`true`} ${ids ? sql`and id = any(${sql.param(ids)}::uuid[])` : sql``} ${after ? sql`and (lower(name), id) > (lower(${after[0]}), ${after[1]}::uuid)` : sql``}
    order by lower(name), id limit ${limit + 1}`);
  return rows;
}

/** The last quote that came out of it. */
export const linkQuote = async (tx: Transaction, id: string, quoteId: string): Promise<void> => void (await tx.execute(sql`update cost_simulations set quote_id = ${quoteId} where id = ${id}`));
