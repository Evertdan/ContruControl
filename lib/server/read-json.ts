import { AppError } from '@/core/shared/errors';
import { readBody } from './read-body.ts';

/** What Next.js lets through. A smaller one would stop for good the queue of a phone that was away for long: it sends fifty captures at once. */
const batchBytes = 10 * 1024 * 1024;
/** Enough for any form that is not a list. */
export const formBytes = 64 * 1024;

export async function readJson(request: Request, maxBytes = batchBytes): Promise<unknown> {
  try {
    return JSON.parse(new TextDecoder().decode(await readBody(request, maxBytes)), (key, value) => {
      const written = `${key}${typeof value === 'string' ? value : ''}`;
      if (written.includes('\0') || !written.isWellFormed()) throw new Error('PostgreSQL cannot save this character');
      return value;
    });
  } catch {
    // It is too long, it is not JSON or the phone lost its connection: none is a failure of ours.
  }
  throw new AppError('INVALID_JSON', 'No pudimos leer la solicitud.');
}
