import type { Member } from '@/components/navigation/member';
import { type Action, permissions, reaches } from '@/core/shared/permissions';
import type { OrderStatus } from './order-status';

export type Item = { id: string; product_id: string; product_name: string; unit: string; quantity: string; received_quantity: string; unit_price_cents: number; total_cents: number; budget_category: string | null };
export type ExcessDecision = 'duplicate' | 'arrived' | 'returned';
export type Reception = {
  id: string; received_at: string; receiver: string | null; needs_review: boolean; notes: string | null; files: { id: string; name: string; status: 'pending' | 'ready' | 'failed' }[];
  items: { id: string; order_item_id: string; product_name: string; unit: string; ok_quantity: string; missing_quantity: string; damaged_quantity: string; reason: string | null;
    /** What came over the order, and what somebody decided about it. */
    excess_quantity: string; excess_decision: ExcessDecision | null; excess_decider: string | null; excess_decided_at: string | null }[];
};
export type Order = {
  id: string; version: number; folio: string | null; status: OrderStatus; status_reason: string | null; created_by: string; submitted_by: string | null; required_approver: 'manager' | 'admin' | null;
  supplier_id: string; project_id: string | null; place_name: string; required_date: string | null; notes: string | null; tax_rate: string; subtotal_cents: number; tax_cents: number; total_cents: number;
  supplier: { name: string; contact_name: string | null; phone: string | null; email: string | null; credit_days: number };
  created_at: string; author: string | null; approved_at: string | null; approver: string | null; shared: { at: string; by: string | null; channel: string } | null; items: Item[]; receptions: Reception[];
};

/** What says that a delivery was registered twice: it stays in the history and counts for nothing. */
export const voidedBy = ({ items }: Reception) => items.find((one) => one.excess_decision === 'duplicate');

/** The same rule as the server: the order of a warehouse is of everybody who has the permission. */
export function canDo({ userId, organization: { role, project_ids } }: Pick<Member, 'userId' | 'organization'>, action: Action, { project_id, created_by }: Pick<Order, 'project_id' | 'created_by'>): boolean {
  if (project_id) return reaches({ userId, role, projectIds: project_ids }, action, { projectId: project_id, createdBy: created_by });
  const scope = permissions[action][role];
  return Boolean(scope) && (scope !== 'own' || created_by === userId);
}

/** From when it is approved: only then the supplier may see it. */
export const isOpenToSupplier = ({ status }: Order) => ['approved', 'partial', 'received', 'closed'].includes(status);
