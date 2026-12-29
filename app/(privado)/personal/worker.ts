import type { Tone } from '@/components/ui/badge';
import type { IconName } from '@/components/ui/icon';
import type { WorkerKind, WorkerStatus } from '@/core/people/domain/worker';

/** The server leaves out what a worker earns when the role may not see it. */
export type Worker = {
  id: string; name: string; kind: WorkerKind; category: string; work_hours: string; lunch_hours: string; pays_overtime: boolean; phone: string | null;
  daily_wage_cents?: number; overtime_rate_cents?: number | null; status: WorkerStatus; terminated_on: string | null; version: number; projects: { id: string; name: string }[];
};
export type WorkerList = { counts: { active: number; inactive: number }; categories: Record<WorkerKind, string[]> };

export const statusLook: Record<WorkerStatus, { tone: Tone; icon: IconName }> = {
  active: { tone: 'success', icon: 'check' }, resting: { tone: 'neutral', icon: 'clock' }, sick: { tone: 'warning', icon: 'clock' }, injured: { tone: 'warning', icon: 'warning' }, terminated: { tone: 'neutral', icon: 'close' },
};
/** `Oficial albañil · Casa García`. */
export const workOf = ({ category, projects }: Worker): string => [category, ...projects.map(({ name }) => name)].join(' · ');
/** `José Martínez` is `JM`, for the circle beside a name. */
export const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
