import { Badge, type Tone } from '@/components/ui/badge';
import type { IconName } from '@/components/ui/icon';

export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'rejected' | 'expired' | 'cancelled';
const shown: Record<QuoteStatus, { label: string; tone: Tone; icon: IconName }> = {
  draft: { label: 'Borrador', tone: 'neutral', icon: 'file' },
  sent: { label: 'Enviada', tone: 'info', icon: 'clock' },
  accepted: { label: 'Aceptada', tone: 'success', icon: 'check' },
  rejected: { label: 'Rechazada', tone: 'error', icon: 'close' },
  expired: { label: 'Vencida', tone: 'warning', icon: 'warning' },
  cancelled: { label: 'Cancelada', tone: 'neutral', icon: 'close' },
};

export function StatusBadge({ status }: { status: QuoteStatus }) {
  const { label, tone, icon } = shown[status];
  return <Badge tone={tone} icon={icon}>{label}</Badge>;
}
