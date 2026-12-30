import { type Entry, incidentTypes, results } from '@/core/daily-logs/domain/daily-log';
import { measure } from '@/core/shared/measure';

/** What can be added to a log, with the words of its section and its button. */
export const kinds = {
  activity: { title: 'Actividades', add: 'Agregar actividad', edit: 'Cambiar actividad' },
  material: { title: 'Materiales', add: 'Agregar material', edit: 'Cambiar material' },
  incident: { title: 'Incidentes', add: 'Agregar incidente', edit: 'Cambiar incidente' },
  decision: { title: 'Decisiones', add: 'Agregar decisión', edit: 'Cambiar decisión' },
} as const;
export type Kind = keyof typeof kinds;

export const percentOf = (progress: unknown): string => (progress === null || progress === undefined ? '' : String(Math.round(Number(progress) * 10_000) / 100));

/** What an entry says besides its description. */
export function entryDetail({ kind, payload }: Pick<Entry, 'kind' | 'payload'>): string {
  const { progress, location, result, quantity, unit, type, resolved, resolution } = payload as Record<string, string | boolean | null | undefined>;
  const parts = kind === 'activity' ? [percentOf(progress) && `${percentOf(progress)} %`, location, results[result as keyof typeof results]]
    : kind === 'material' ? [measure(Number(quantity), unit as string)]
    : kind === 'incident' ? [incidentTypes[type as keyof typeof incidentTypes], resolved ? 'Resuelto' : 'Sin resolver', resolution]
    : [];
  return parts.filter(Boolean).join(' · ');
}
