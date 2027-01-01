import type { Tone } from '@/components/ui/badge';
import type { IconName } from '@/components/ui/icon';
import type { WorkerKind, WorkerStatus } from '@/core/people/domain/worker';

type Wage = { starts_on: string | null; daily_wage_cents: number; overtime_rate_cents: number | null };
/** The server leaves out what a worker earns when the role may not see it. */
export type Worker = {
  id: string; name: string; kind: WorkerKind; category: string; work_hours: string; lunch_hours: string; pays_overtime: boolean; phone: string | null;
  daily_wage_cents?: number; overtime_rate_cents?: number | null; wage_includes_rest?: boolean | null; trade?: string | null; /** Since when each one; the first one has no day. */ wages?: Wage[]; /** About the wage that was just saved. */ warnings?: string[]; status: WorkerStatus; terminated_on: string | null; version: number; projects: { id: string; name: string }[];
};
export type WorkerList = { counts: { active: number; inactive: number }; categories: Record<WorkerKind, string[]>; /** The ones with a minimum wage. */ trades?: string[] };

export const tradeNames: Record<string, string> = { mason: 'Oficial de albañilería' };
/** Each day when one of the two amounts changed. The first amount has no day. */
export const changesOf = (wages: Wage[] = [], name: 'daily_wage_cents' | 'overtime_rate_cents') =>
  wages.flatMap(({ starts_on, [name]: cents }, i) => (starts_on && cents !== wages[i - 1]?.[name] ? [{ starts_on, cents }] : []));
export const statusLook: Record<WorkerStatus, { tone: Tone; icon: IconName }> = {
  active: { tone: 'success', icon: 'check' }, resting: { tone: 'neutral', icon: 'clock' }, unavailable: { tone: 'warning', icon: 'clock' }, terminated: { tone: 'neutral', icon: 'close' },
};
/** `Oficial albañil · Casa García`. */
export const workOf = ({ category, projects }: Worker): string => [category, ...projects.map(({ name }) => name)].join(' · ');
/** `José Martínez` is `JM`, for the circle beside a name. */
export const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
