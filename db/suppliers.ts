import { sql } from 'drizzle-orm';
import { phoneIn, plain } from './clients';
import type { Transaction } from './tenant';

export type FoundSupplier = { id: string; name: string; phone: string | null; city: string | null };
/** Up to `limit`, and one more when there are others. */
export async function findSuppliers(tx: Transaction, search: string, limit: number): Promise<FoundSupplier[]> {
  const phone = phoneIn(search);
  const texts = ['name', 'contact_name'].map((name) => sql`position(${plain(sql`${search}::text`)} in ${plain(sql`coalesce(${sql.identifier(name)}, '')`)}) > 0`);
  if (phone) texts.push(sql`position(${phone}::text in phone) > 0`);
  const { rows } = await tx.execute<FoundSupplier>(sql`
    select id, name, phone, city from suppliers where archived_at is null and (${sql.join(texts, sql` or `)}) order by lower(name), id limit ${limit + 1}`);
  return rows;
}
