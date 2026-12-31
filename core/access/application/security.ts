import { APIError } from 'better-auth/api';
import { AppError } from '@/core/shared/errors';
import { closeSessions, openSessions } from '@/db/access';
import { database } from '@/db/client';
import { auth } from '@/lib/server/auth';
import { readFields } from '@/lib/server/fields';
import { createLimit } from '@/lib/server/rate-limit';
import { deviceName } from '../domain/device.ts';
import { changePasswordFields } from './account-input.ts';
import type { Identity } from './get-auth-context.ts';

/** Why the library refused something, or nothing when it is a failure. */
export const codeOf = (error: unknown) => (error instanceof APIError ? error.body?.code : undefined);

/** Who has the phone of somebody else in their hand must not try passwords without end. */
export const limit = createLimit(10, 600_000);

/** It is of the person, not of a company: it also works without one, or when its plan ended. */
export function known(identity: Identity | null): { userId: string; sessionId: string } {
  if (!identity?.sessionId) throw new AppError('UNAUTHENTICATED', 'Inicia sesión para continuar.');
  return { userId: identity.userId, sessionId: identity.sessionId };
}

export async function listSessions(identity: Identity | null) {
  const { userId, sessionId } = known(identity);
  const sessions = await openSessions(database(), userId);
  return sessions.map(({ id, user_agent, created_at }) => ({ id, device: deviceName(user_agent), entered_at: new Date(created_at).toISOString(), is_this: id === sessionId }));
}

/** The next request of that device is refused. Closing it again answers the same. */
export async function closeSession(identity: Identity | null, id: string): Promise<void> {
  const { userId, sessionId } = known(identity);
  if (id === sessionId) throw new AppError('VALIDATION_FAILED', 'Esta es la sesión que estás usando. Ciérrala desde Ajustes.');
  await closeSessions(database(), userId, sessionId, id);
}

export async function changePassword(identity: Identity | null, input: unknown, headers: Headers): Promise<void> {
  const { userId, sessionId } = known(identity);
  const { current_password, password } = readFields(changePasswordFields, input, 'Revisa los datos marcados.');
  limit(userId);
  const refuse = (error: unknown): never => {
    if (codeOf(error) !== 'INVALID_PASSWORD') throw error;
    throw new AppError('VALIDATION_FAILED', 'Revisa los datos marcados.', { current_password: 'Esta no es tu contraseña actual.' });
  };
  // The others close before the change: if this fails, nothing changed and the same form can be sent again.
  await auth().api.verifyPassword({ body: { password: current_password }, headers }).catch(refuse);
  await closeSessions(database(), userId, sessionId);
  await auth().api.changePassword({ body: { currentPassword: current_password, newPassword: password }, headers }).catch(refuse);
  // And whoever entered in between with the old one. The library would also replace this session, and forget its company.
  await closeSessions(database(), userId, sessionId);
}
