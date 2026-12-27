import { sql } from 'drizzle-orm';
import { yearOf } from '@/core/shared/dates';
import { folioFormats, formatFolio, type FolioDocument } from '@/core/shared/folio';
import type { Transaction } from './tenant';

/**
 * Takes the next folio. Call it in the transaction that saves the document: requests that
 * arrive together wait in line, and a document that fails does not leave a gap.
 * `day` is the date of issue in the time zone of the company.
 */
export async function nextFolio(tx: Transaction, organizationId: string, document: FolioDocument, day: string): Promise<string> {
  const year = yearOf(day);
  const { rows } = await tx.execute<{ last_value: number }>(sql`
    insert into folio_counters (organization_id, prefix, year, last_value)
    values (${organizationId}, ${folioFormats[document].prefix}, ${year}, 1)
    on conflict (organization_id, prefix, year) do update set last_value = folio_counters.last_value + 1
    returning last_value`);
  return formatFolio(document, year, rows[0]!.last_value);
}
