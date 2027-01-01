import type { Member } from '@/components/navigation/member';
import { dec, decimalText } from '@/core/shared/money';
import { type Action, permissions, reaches } from '@/core/shared/permissions';
import type { OrderStatus } from './order-status';

export type Item = { id: string; product_id: string; product_name: string; unit: string; quantity: string; received_quantity: string; unit_price_cents: number; total_cents: number; budget_category: string | null };
export type ExcessDecision = 'duplicate' | 'arrived' | 'returned';
export type Reception = {
  id: string; received_at: string; receiver: string | null; needs_review: boolean; notes: string | null; voided_at: string | null; voider: string | null; void_reason: string | null; files: { id: string; name: string; status: 'pending' | 'ready' | 'failed' }[];
  items: { id: string; order_item_id: string; product_name: string; unit: string; ok_quantity: string; missing_quantity: string; damaged_quantity: string; reason: string | null;
    /** What came over the order, and what somebody decided about it. */
    excess_quantity: string; excess_decision: ExcessDecision | null; excess_decider: string | null; excess_decided_at: string | null }[];
};
export type Order = {
  id: string; version: number; folio: string | null; status: OrderStatus; status_reason: string | null; created_by: string; submitted_by: string | null; required_approver: 'manager' | 'admin' | null;
  supplier_id: string; project_id: string | null; place_name: string; committed_cents?: number; required_date: string | null; notes: string | null; tax_rate: string; subtotal_cents: number; tax_cents: number; total_cents: number;
  supplier: { name: string; contact_name: string | null; phone: string | null; email: string | null; credit_days: number };
  created_at: string; author: string | null; approved_at: string | null; approver: string | null; shared: { at: string; by: string | null; channel: string } | null; items: Item[]; receptions: Reception[];
};

/** Who voided a delivery and when: with a reason, or without it because it was registered twice. It stays in the history and counts for nothing. */
export function voidedBy({ items, voided_at, voider, void_reason }: Reception): { name: string | null; at: string | null; reason: string | null } | undefined {
  if (voided_at) return { name: voider, at: voided_at, reason: void_reason };
  const repeated = items.find((one) => one.excess_decision === 'duplicate');
  return repeated && { name: repeated.excess_decider, at: repeated.excess_decided_at, reason: null };
}

/** How much of what came over the order fits in it, because another delivery was voided. What was confirmed later does not take its place. */
export function fitting({ items, receptions }: Order, item: Reception['items'][number]): string {
  const { quantity } = items.find((one) => one.id === item.order_item_id) ?? { quantity: '0' };
  const isBefore = ({ excess_decided_at }: Reception['items'][number]) => !item.excess_decided_at || String(excess_decided_at) < item.excess_decided_at;
  const taken = receptions.filter((one) => !voidedBy(one)).flatMap((one) => one.items).filter((one) => one.order_item_id === item.order_item_id)
    .reduce((sum, one) => sum + dec(one.ok_quantity) - (one.id !== item.id && one.excess_decision === 'arrived' && isBefore(one) ? 0n : dec(one.excess_quantity)), 0n);
  const [left, over] = [dec(quantity) - taken, dec(item.excess_quantity)];
  return left <= 0n ? '0' : decimalText(left < over ? left : over);
}

/** The same rule as the server: the order of a warehouse is of everybody who has the permission. */
export function canDo({ userId, organization: { role, project_ids } }: Pick<Member, 'userId' | 'organization'>, action: Action, { project_id, created_by }: Pick<Order, 'project_id' | 'created_by'>): boolean {
  if (project_id) return reaches({ userId, role, projectIds: project_ids }, action, { projectId: project_id, createdBy: created_by });
  const scope = permissions[action][role];
  return Boolean(scope) && (scope !== 'own' || created_by === userId);
}

/** From when it is approved: only then the supplier may see it. */
export const isOpenToSupplier = ({ status }: Order) => ['approved', 'partial', 'received', 'closed'].includes(status);
