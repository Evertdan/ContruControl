import { AppError } from '@/core/shared/errors';
import { readBody } from './read-body.ts';

export const wrongFile = (message: string) => new AppError('VALIDATION_FAILED', message, { file: message });

/** The file in the body of a request. It stops reading as soon as it passes the limit. */
export async function readUpload(request: Request, megabytes: number, ask: string): Promise<Uint8Array> {
  const bytes = await readBody(request, megabytes * 1024 * 1024).catch(() => { throw wrongFile('El archivo no se terminó de subir.'); });
  if (!bytes) throw wrongFile(`El archivo pasa de ${megabytes} MB.`);
  if (bytes.length === 0) throw wrongFile(ask);
  return new Uint8Array(bytes);
}
