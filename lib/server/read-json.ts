import { AppError } from '@/core/shared/errors';

export const readJson = (request: Request): Promise<unknown> =>
  request.json().catch(() => {
    // It is not JSON or the phone lost its connection: neither is a failure of ours.
    throw new AppError('INVALID_JSON', 'No pudimos leer la solicitud.');
  });
