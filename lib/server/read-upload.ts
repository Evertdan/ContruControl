import { AppError } from '@/core/shared/errors';

export const wrongFile = (message: string) => new AppError('VALIDATION_FAILED', message, { file: message });

/** The file in the body of a request. It stops reading as soon as it passes the limit. */
export async function readUpload(request: Request, megabytes: number, ask: string): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  const maxBytes = megabytes * 1024 * 1024;
  let size = 0;
  try {
    for await (const part of request.body ?? []) {
      size += part.length;
      if (size > maxBytes) break;
      parts.push(part);
    }
  } catch {
    throw wrongFile('El archivo no se terminó de subir.');
  }
  if (size > maxBytes) throw wrongFile(`El archivo pasa de ${megabytes} MB.`);
  if (size === 0) throw wrongFile(ask);
  return new Uint8Array(Buffer.concat(parts));
}
