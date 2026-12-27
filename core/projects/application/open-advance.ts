import { advance } from '@/core/shared/money';
import { recordChange } from '@/db/activity';
import { addAdvance } from '@/db/projects';
import type { Transaction } from '@/db/tenant';

type Owner = { organizationId: string; userId: string; projectId: string };
type Terms = { name: string; start_date: string; contract_cents: number; advance_rate: string; tax_rate: string };

/** What the client owes before the work starts, with its tax. Without an advance there is no account. */
export async function openAdvance(tx: Transaction, owner: Owner, client: { id: string; name: string }, project: Terms): Promise<void> {
  const { subtotal, tax, total } = advance(BigInt(project.contract_cents), project.advance_rate, project.tax_rate);
  if (total <= 0n) return;
  const entityId = await addAdvance(tx, owner, { client_id: client.id, debtor_name: client.name, description: `Anticipo de ${project.name}`, due_date: project.start_date, subtotal_cents: Number(subtotal), tax_cents: Number(tax) });
  await recordChange(tx, { ...owner, action: 'income.create', entityType: 'receivable', entityId, summary: `Creó la cuenta por cobrar del anticipo de ${project.name}.` });
}
