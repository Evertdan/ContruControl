export const logTypes = { daily: 'Diaria', weekly: 'Semanal', milestone: 'Hito', incident: 'Incidente', visit: 'Visita' };
export type LogType = keyof typeof logTypes;
export const weathers = { sunny: 'Soleado', cloudy: 'Nublado', rainy: 'Lluvia', extreme: 'Clima extremo' };
export type Weather = keyof typeof weathers;
export const results = { advanced: 'Avanzó', finished: 'Terminado', suspended: 'Suspendido' };
export const incidentTypes = { accident: 'Accidente', technical: 'Problema técnico', delay: 'Retraso', other: 'Otro' };

/** The most entries of a log, so that one never becomes too heavy for a phone. */
export const maxEntries = 200;
export const maxPhotos = 20;

type Payload = Record<string, string | number | boolean | null>;
export type Entry = { id: string; kind: string; description: string; payload: Payload };

/** Whether two captures of an entry say the same. The database does not keep the order of the payload, and the name of a worker can change. */
export function isSameEntry(one: Entry, other: Entry): boolean {
  const names = [...new Set([...Object.keys(one.payload), ...Object.keys(other.payload)])];
  return one.kind === other.kind && (one.kind === 'person' || one.description === other.description) && names.every((name) => (one.payload[name] ?? null) === (other.payload[name] ?? null));
}

/** Why a log cannot be closed yet. Its weather is always there. */
export const closeProblem = (entries: { kind: string }[]): string | undefined =>
  entries.some(({ kind }) => kind === 'activity' || kind === 'incident') ? undefined : 'Agrega al menos una actividad o un incidente antes de cerrar.';

/** Two people can add the same worker. It is one presence, not two. */
export const isSamePerson = (one: Entry, other: Entry): boolean => one.kind === 'person' && other.kind === 'person' && one.payload.employee_id === other.payload.employee_id;
