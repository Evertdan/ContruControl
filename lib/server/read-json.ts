import { AppError } from '@/core/shared/errors';

export async function readJson(request: Request): Promise<unknown> {
  try {
    return JSON.parse(await request.text(), (key, value) => {
      const written = `${key}${typeof value === 'string' ? value : ''}`;
      if (written.includes('\0') || !written.isWellFormed()) throw new Error('PostgreSQL cannot save this character');
      return value;
    });
  } catch {
    // It is not JSON or the phone lost its connection: neither is a failure of ours.
  }
  throw new AppError('INVALID_JSON', 'No pudimos leer la solicitud.');
}
