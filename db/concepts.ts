import { sql } from 'drizzle-orm';
import type { Page } from '@/lib/server/page';
import { plain } from './clients';
import type { Kind, Saved } from './records';
import type { Transaction } from './tenant';

export type ConceptFields = { name: string; category: string; unit: string; cost_cents: number };
export type Concept = Saved<ConceptFields> & { updated_at: string };

export const concepts: Kind<ConceptFields> = {
  table: 'concepts',
  entityType: 'concept',
  action: 'concept.write',
  fields: ['name', 'category', 'unit', 'cost_cents'],
  columns: sql.raw('id, name, category, unit, cost_cents::float8 as cost_cents, version, archived_at, to_char(updated_at at time zone \'utc\', \'YYYY-MM-DD"T"HH24:MI:SS"Z"\') as updated_at'),
  messages: { missing: 'No encontramos este concepto.', duplicate: 'Ese concepto ya existe con otros datos.', changed: 'Alguien cambió este concepto. Revisa los datos actuales.' },
};

export async function listConcepts(tx: Transaction, { after, limit }: Page, archived: boolean, q = ''): Promise<Concept[]> {
  const { rows } = await tx.execute<Concept>(sql`
    select ${concepts.columns} from concepts
    where (archived_at is not null) = ${archived} ${q ? sql`and (position(${plain(sql`${q}::text`)} in ${plain(sql`name`)}) > 0 or position(${plain(sql`${q}::text`)} in ${plain(sql`category`)}) > 0)` : sql``}
      ${after ? sql`and (lower(name), id) > (lower(${after[0]}), ${after[1]}::uuid)` : sql``}
    order by lower(name), id limit ${limit + 1}`);
  return rows;
}

export async function conceptNames(tx: Transaction): Promise<string[]> {
  const { rows } = await tx.execute<{ name: string }>(sql`select name from concepts where archived_at is null`);
  return rows.map(({ name }) => name);
}
