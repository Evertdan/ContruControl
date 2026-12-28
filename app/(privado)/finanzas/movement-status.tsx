import { Badge, type Tone } from '@/components/ui/badge';
import type { IconName } from '@/components/ui/icon';
import { formatMxn } from '@/core/shared/money';

export type Movement = {
  id: string; folio: string; version: number; type: 'expense' | 'income'; status: 'pending' | 'approved' | 'rejected' | 'cancelled'; category: string; description: string; occurred_on: string;
  subtotal_cents: number; tax_cents: number; total_cents: number; payment_method: string; has_invoice: boolean; source_type: string; created_by: string;
  project_id: string | null; budget_category_id: string | null; required_approver: 'manager' | 'admin' | null; decision_reason: string | null;
};
export const money = (cents: number) => formatMxn(BigInt(cents));

const shown: Record<Movement['status'], { label: string; tone: Tone; icon: IconName }> = {
  pending: { label: 'Por autorizar', tone: 'warning', icon: 'clock' },
  approved: { label: 'Aprobado', tone: 'success', icon: 'check' },
  rejected: { label: 'Rechazado', tone: 'error', icon: 'warning' },
  cancelled: { label: 'Cancelado', tone: 'neutral', icon: 'close' },
};
export function MovementBadge({ type, status }: Pick<Movement, 'type' | 'status'>) {
  const { label, tone, icon } = shown[status];
  return <Badge tone={tone} icon={icon}>{type === 'income' && status === 'approved' ? 'Cobrado' : label}</Badge>;
}
