import { AppError } from '@/core/shared/errors';

export const readJson = (request: Request): Promise<unknown> =>
  request.json().catch(() => {
    throw new AppError('INVALID_JSON', 'No pudimos leer la solicitud.');
  });
