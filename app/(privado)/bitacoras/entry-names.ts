import { type Entry, results } from '@/core/daily-logs/domain/daily-log';

/** What can be added to a log, with the words of its section and its button. */
export const kinds = {
  activity: { title: 'Actividades', add: 'Agregar actividad', edit: 'Cambiar actividad' },
} as const;
export type Kind = keyof typeof kinds;

export const percentOf = (progress: unknown): string => (progress === null || progress === undefined ? '' : String(Math.round(Number(progress) * 10_000) / 100));

/** What an entry says besides its description. */
export function entryDetail({ kind, payload }: Pick<Entry, 'kind' | 'payload'>): string {
  const { progress, location, result } = payload as Record<string, string | null | undefined>;
  const parts = kind === 'activity' ? [percentOf(progress) && `${percentOf(progress)} %`, location, results[result as keyof typeof results]] : [];
  return parts.filter(Boolean).join(' · ');
}
