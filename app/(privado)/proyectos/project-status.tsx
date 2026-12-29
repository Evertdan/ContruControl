import { Badge, type Tone } from '@/components/ui/badge';
import type { IconName } from '@/components/ui/icon';

export type ProjectStatus = 'active' | 'suspended' | 'completed' | 'cancelled';
const shown: Record<ProjectStatus, { label: string; tone: Tone; icon: IconName }> = {
  active: { label: 'Activa', tone: 'success', icon: 'check' },
  suspended: { label: 'Suspendida', tone: 'neutral', icon: 'file' },
  completed: { label: 'Terminada', tone: 'info', icon: 'check' },
  cancelled: { label: 'Cancelada', tone: 'neutral', icon: 'close' },
};

export function StatusBadge({ status }: { status: ProjectStatus }) {
  const { label, tone, icon } = shown[status];
  return <Badge tone={tone} icon={icon}>{label}</Badge>;
}
