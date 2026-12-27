export type SystemStatus = { state: 'ok' | 'slow' | 'down'; checked_at: string };

/** Above this, guide 12 raises the slow response alert. */
export const SLOW_MS = 1000;

/** `databaseMs` is null when the database did not answer. */
export function describeSystem(databaseMs: number | null, checkedAt: string): SystemStatus {
  if (databaseMs === null) return { state: 'down', checked_at: checkedAt };
  return { state: databaseMs > SLOW_MS ? 'slow' : 'ok', checked_at: checkedAt };
}
