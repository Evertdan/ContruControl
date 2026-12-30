import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { authorize } from '@/core/shared/permissions';
import { readFields } from '@/lib/server/fields';
import { log } from '@/lib/server/log';

const count = z.int().min(0).max(100_000);
/** Client, project, concepts and profit, in the order of the screen. */
const timing = z.strictObject({ steps: z.array(z.strictObject({ seconds: count, taps: count })).length(4) });

/** How long a quote took and how many taps, by step. Only numbers: it does not say which quote it was, nor of whom. */
export function recordTiming(person: AuthContext, input: unknown): void {
  authorize(person, 'quote.create');
  const { steps } = readFields(timing, input, 'Revisa la medición.');
  log('info', 'quote_timing', { quote_steps: steps });
}
