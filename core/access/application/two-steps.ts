import { symmetricDecrypt } from 'better-auth/crypto';
import { AppError } from '@/core/shared/errors';
import { database } from '@/db/client';
import { cancellingRemovals, findChallenged, findTwoSteps, takeStep, turnOff, turnOn, type TwoSteps } from '@/db/two-steps';
import { auth } from '@/lib/server/auth';
import { readFields } from '@/lib/server/fields';
import { stepOf } from './app-code.ts';
import { codeFields, passwordFields, recoveryFields } from './account-input.ts';
import type { Identity } from './get-auth-context.ts';
import { codeOf, known, limit } from './security.ts';

const check = 'Revisa los datos marcados.';
const wrongCode = (code = 'El código no es correcto. Escribe el que ves ahora en tu aplicación.') => new AppError('VALIDATION_FAILED', check, { code });
const alreadyOn = () => new AppError('INVALID_TRANSITION', 'La verificación en dos pasos ya está activa.');
const stepNow = async (code: string, { secret }: TwoSteps) => stepOf(code, await symmetricDecrypt({ key: (await auth().$context).secretConfig, data: secret }));

function refuse(error: unknown): never {
  const code = codeOf(error);
  if (code === 'INVALID_PASSWORD') throw new AppError('VALIDATION_FAILED', check, { password: 'Esta no es tu contraseña.' });
  if (code === 'TOTP_ALREADY_ENABLED') throw alreadyOn();
  if (code === 'TWO_FACTOR_NOT_ENABLED') throw new AppError('INVALID_TRANSITION', 'La verificación en dos pasos está apagada.');
  throw error;
}
/** The password of who is asking, with a limit: the session may be open in the phone of somebody else. */
function confirmed(identity: Identity | null, input: unknown) {
  const { userId } = known(identity);
  const body = readFields(passwordFields, input, check);
  limit(userId);
  return { userId, body };
}

/** Also before touching the two steps of somebody else: it is always the password of who is asking. */
export async function confirmPassword(identity: Identity | null, input: unknown, headers: Headers): Promise<string> {
  const { userId, body } = confirmed(identity, input);
  await auth().api.verifyPassword({ body, headers }).catch(refuse);
  return userId;
}

export async function readTwoSteps(identity: Identity | null) {
  const { userId } = known(identity);
  const isOn = Boolean((await findTwoSteps(database(), userId))?.is_on);
  const left = isOn ? (await auth().api.viewBackupCodes({ body: { userId } })).backupCodes.length : 0;
  return { is_on: isOn, recovery_codes: left };
}

/** A new key, which changes nothing until its first code arrives. This is the only time that it is shown. */
export async function startTwoSteps(identity: Identity | null, input: unknown, headers: Headers) {
  const { body } = confirmed(identity, input);
  const made = await auth().api.enableTwoFactor({ body: { ...body, method: 'totp' }, headers }).catch(refuse);
  if (made.method !== 'totp') throw new Error('The library made another kind of second step');
  return { uri: made.totpURI, key: new URL(made.totpURI).searchParams.get('secret')!, recovery_codes: made.backupCodes };
}

/** The library would replace this session, and what the phone is sending at that moment would be refused. */
export async function confirmTwoSteps(identity: Identity | null, input: unknown): Promise<void> {
  const { userId } = known(identity);
  const { code } = readFields(codeFields, input, check);
  limit(userId);
  const steps = await findTwoSteps(database(), userId);
  if (!steps) throw new AppError('INVALID_TRANSITION', 'Empieza otra vez: pide una clave nueva.');
  if (steps.is_on) throw alreadyOn();
  const step = await stepNow(code, steps);
  if (step === undefined || !(await turnOn(database(), steps, step))) throw wrongCode();
}

export async function stopTwoSteps(identity: Identity | null, input: unknown, headers: Headers): Promise<void> {
  await turnOff(database(), await confirmPassword(identity, input, headers));
}

/** The ones of before stop working. */
export async function renewRecoveryCodes(identity: Identity | null, input: unknown, headers: Headers) {
  const { body } = confirmed(identity, input);
  return { recovery_codes: (await auth().api.generateBackupCodes({ body, headers }).catch(refuse)).backupCodes };
}

const again = () => new AppError('VALIDATION_FAILED', 'Este paso venció. Escribe tu contraseña otra vez.');
function refuseEntry(error: unknown): never {
  const code = codeOf(error) ?? '';
  if (code === 'INVALID_CODE') throw wrongCode();
  if (code === 'INVALID_BACKUP_CODE') throw new AppError('VALIDATION_FAILED', check, { recovery_code: 'Este código no es correcto o ya se usó.' });
  if (code === 'ACCOUNT_TEMPORARILY_LOCKED') throw new AppError('RATE_LIMITED', 'Hubo muchos códigos equivocados. Espera 15 minutos e intenta de nuevo.');
  if (['INVALID_TWO_FACTOR_COOKIE', 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE', 'TOTP_NOT_ENABLED', 'BACKUP_CODES_NOT_ENABLED'].includes(code)) throw again();
  throw error;
}
const decoded = (value: string) => { try { return decodeURIComponent(value); } catch { return ''; } };

/**
 * Opens the session of who already wrote the password in this browser: its challenge travels in a private cookie.
 * The library counts the wrong codes, five for each password and ten for each person, and spends the recovery code.
 */
export async function passSecondStep(input: unknown, headers: Headers): Promise<{ userId: string; sessionToken: string | undefined; cookies: Headers }> {
  const isRecovery = typeof input === 'object' && input !== null && 'recovery_code' in input;
  const code = isRecovery ? readFields(recoveryFields, input, check).recovery_code : readFields(codeFields, input, check).code;
  const [, name, written = ''] = headers.get('cookie')?.match(/(?:^|;\s*)((?:__Secure-)?cc\.two_factor)=([^;]*)/) ?? [];
  const signed = decoded(written);
  const challenge = signed.slice(0, Math.max(signed.lastIndexOf('.'), 0));
  if (!name || !challenge) throw again();
  // Only that cookie, written by us: the library has to read the same challenge, and with an open session it would check the codes of that one, without counting.
  const request = { headers: new Headers(headers), returnHeaders: true } as const;
  request.headers.set('cookie', `${name}=${encodeURIComponent(signed)}`);
  const steps = await findChallenged(database(), challenge);
  if (!steps) throw again();
  if (!isRecovery) {
    const step = await stepNow(code, steps);
    if (step !== undefined && !(await takeStep(database(), steps.user_id, step))) throw wrongCode('Ese código ya se usó. Espera el siguiente.');
  }
  const { headers: cookies, response } = await cancellingRemovals(database(), steps.user_id, () =>
    (isRecovery ? auth().api.verifyBackupCode({ body: { code }, ...request }) : auth().api.verifyTOTP({ body: { code }, ...request })).catch(refuseEntry));
  return { userId: response.user.id, sessionToken: response.token, cookies };
}
