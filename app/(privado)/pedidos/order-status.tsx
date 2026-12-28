import { Badge, type Tone } from '@/components/ui/badge';
import type { IconName } from '@/components/ui/icon';

export type OrderStatus = 'draft' | 'pending_approval' | 'approved' | 'partial' | 'received' | 'closed' | 'rejected' | 'cancelled';
export const orderStatuses: Record<OrderStatus, { label: string; tone: Tone; icon: IconName }> = {
  draft: { label: 'Borrador', tone: 'neutral', icon: 'file' },
  pending_approval: { label: 'Por autorizar', tone: 'warning', icon: 'clock' },
  approved: { label: 'Por recibir', tone: 'info', icon: 'truck' },
  partial: { label: 'Recibido en parte', tone: 'warning', icon: 'truck' },
  received: { label: 'Recibido', tone: 'success', icon: 'check' },
  closed: { label: 'Cerrado', tone: 'neutral', icon: 'check' },
  rejected: { label: 'Rechazado', tone: 'error', icon: 'close' },
  cancelled: { label: 'Cancelado', tone: 'neutral', icon: 'close' },
};

export function OrderBadge({ status }: { status: OrderStatus }) {
  const { label, tone, icon } = orderStatuses[status];
  return <Badge tone={tone} icon={icon}>{label}</Badge>;
}
