import { AppError } from '@/core/shared/errors';

const MAX_KEYS = 10_000;

/** Counts attempts per key in windows of time. It lives in memory: the app is one process, and a restart only forgives. */
export function createLimit(max: number, windowMs: number) {
  const seen = new Map<string, { until: number; count: number }>();
  return (key: string, now = Date.now()): void => {
    const current = seen.get(key);
    if (current && current.until > now) {
      current.count += 1;
      if (current.count > max) throw new AppError('RATE_LIMITED', 'Hiciste muchos intentos en poco tiempo. Continúa en unos minutos.');
      return;
    }
    // The first key is always the oldest: it leaves, so an attack with many addresses does not fill the memory.
    seen.delete(key);
    if (seen.size >= MAX_KEYS) seen.delete(seen.keys().next().value!);
    seen.set(key, { until: now + windowMs, count: 1 });
  };
}

/** For what costs most to answer: lists as files, reports and search. Nobody asks this many by hand, not even waiting for twenty PDFs. Each route counts apart. */
const expensive = createLimit(300, 600_000);
export const limitExpensive = (route: 'exports' | 'reports' | 'reports/clients' | 'reports/flow' | 'search', { userId }: { userId: string }): void => expensive(`${route} ${userId}`);

/** The address that our own proxy saw. What the visitor writes in the header comes before it. */
export const addressOf = (request: Request): string => request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown';
