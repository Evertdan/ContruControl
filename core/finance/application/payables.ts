import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { findPayable, fuelOf, listPayables, paymentsOfPayable, totalPayables, type Payable } from '@/db/payables';
import { receivableViews } from '@/db/receivables';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { readFields } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';

const uuid = z.uuid().toLowerCase();
const filters = z.object({ view: z.enum(receivableViews).default('pending'), project_id: uuid.optional(), supplier_id: uuid.optional(), q: z.string().trim().max(100).default('') });

export async function reachPayable(tx: Transaction, id: string, lock = false): Promise<Payable> {
  const found = z.uuid().safeParse(id).success ? await findPayable(tx, id, lock) : undefined;
  if (!found) throw new AppError('NOT_FOUND', 'No encontramos esta cuenta por pagar.');
  return found;
}
/** With how much of its VAT is of fuel now: in cash it is lost, whatever the total. */
export const withPayments = async (tx: Transaction, id: string) => ({ ...(await reachPayable(tx, id)), fuel_tax_cents: (await fuelOf(tx, id)).tax_cents, payments: await paymentsOfPayable(tx, id) });

/** What the company owes, with the totals of today. */
export async function getPayables(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  authorize(person, 'payable.read');
  const page = readPage(query);
  const filter = readFields(filters, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  return withOrganization(db, person.organizationId, async (tx) => {
    const { today } = await companyDays(tx, person.organizationId, null);
    return { ...toPage(await listPayables(tx, page, filter, today), page, ({ due_date }) => due_date), today, totals: await totalPayables(tx, filter, today) };
  });
}

export async function getPayable(person: AuthContext, id: string, db: Database = database()) {
  authorize(person, 'payable.read');
  return withOrganization(db, person.organizationId, (tx) => withPayments(tx, id));
}
