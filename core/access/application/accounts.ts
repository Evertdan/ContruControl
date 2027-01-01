import { createHash } from 'node:crypto';
import { AppError } from '@/core/shared/errors';
import { forgetUnverified, keepingRegistration, saveProfile } from '@/db/access';
import { recordSignIn } from '@/db/activity';
import { database } from '@/db/client';
import { claimDevice } from '@/db/push';
import { auth } from '@/lib/server/auth';
import { deviceCookie, deviceOf } from '@/lib/server/device-cookie';
import { readFields } from '@/lib/server/fields';
import { reportError } from '@/lib/server/monitor';
import { createLimit } from '@/lib/server/rate-limit';
import { acceptedText, closedSignUp, isSignUpOpen, publicationOf } from '../domain/legal.ts';
import { emailFields, resetFields, signInFields, signUpFields, verifyFields } from './account-input.ts';
import { codeOf } from './security.ts';
import { passSecondStep } from './two-steps.ts';

const check = 'Revisa los datos marcados.';
const MINUTE = 60_000;
/** An address tries a few times with the same account and some with all, and an account receives some from everywhere. */
const limits = { address: createLimit(100, 10 * MINUTE), person: createLimit(10, 10 * MINUTE), account: createLimit(100, 10 * MINUTE), again: createLimit(1, MINUTE), emails: createLimit(6, 60 * MINUTE) };
type Purpose = 'register' | 'recover';

function attempt(email: string, address: string): void {
  limits.address(address); // first, so one address cannot fill the others until they forget
  limits.person(`${address} ${email}`);
  limits.account(email);
}
/** One code each minute and a few in an hour, so nobody fills the mailbox of another person. Each purpose counts apart: registering again and again does not stop its owner from recovering the account. */
function mayWrite(email: string, purpose: Purpose): void {
  limits.again(`${purpose} ${email}`);
  limits.emails(`${purpose} ${email}`);
}

const expired = () => new AppError('VALIDATION_FAILED', 'Tu registro venció. Crea tu cuenta de nuevo.');
const wrongCode = () => new AppError('VALIDATION_FAILED', check, { code: 'El código no es correcto o ya venció. Pide otro.' });
function refuseCode(error: unknown): never {
  throw ['INVALID_OTP', 'OTP_EXPIRED', 'TOO_MANY_ATTEMPTS', 'USER_NOT_FOUND'].includes(codeOf(error) ?? '') ? wrongCode() : error;
}

/** `rings`: the notices of this browser are of who entered. If not, the browser also has to let them go. */
type Entry = { rings: boolean; cookies: Headers };
async function claimBrowser(userId: string, sessionToken: string | null | undefined, headers: Headers, cookies: Headers): Promise<Entry> {
  const device = deviceOf(headers);
  // The session is open: a failure cannot stop the entry, and the browser lets them go.
  const rings = Boolean(device && sessionToken && (await claimDevice(database(), userId, device, sessionToken).catch((error) => (reportError(error), false))));
  if (device && !rings) cookies.append('set-cookie', deviceCookie('', 0));
  return { rings, cookies };
}

const sendCode = (email: string) => auth().api.sendVerificationOTP({ body: { email, type: 'email-verification' } });
const adapter = async () => (await auth().$context).internalAdapter;
const personWith = async (email: string) => (await (await adapter()).findUserByEmail(email))?.user;

/**
 * `pending` identifies this registration and travels in a private cookie: only who chose the password can verify
 * the email with it. The answer is the same when the email has an account, and its owner receives a notice.
 */
export async function signUp(input: unknown, address: string): Promise<{ pending: string }> {
  const now = new Date();
  if (!isSignUpOpen(process.env, now)) throw new AppError('FORBIDDEN', closedSignUp);
  const { name, email, phone, password, accept_promotions } = readFields(signUpFields, input, check);
  attempt(email, address);
  mayWrite(email, 'register');
  await forgetUnverified(database(), email);
  const known = await personWith(email);
  const publication = publicationOf(process.env, now);
  const acceptance = { termsVersion: publication.version, termsAcceptedAt: now, termsIp: address, termsHash: createHash('sha256').update(acceptedText(publication)).digest('hex'), acceptsPromotions: accept_promotions };
  const { user } = await auth().api.signUpEmail({ body: { name, email, password, phone, ...acceptance } });
  if (!known) await sendCode(email);
  return { pending: user.id };
}

/** Ends the registration and opens the session. */
export async function verifyEmail(input: unknown, pending: string | undefined, headers: Headers, address: string): Promise<Entry> {
  const { email, code } = readFields(verifyFields, input, check);
  if (!pending) throw expired();
  attempt(email, address);
  const person = await personWith(email);
  if (!person || person.emailVerified || person.id !== pending) throw wrongCode();
  // The library looks for the email, not for the person: nobody may register it again in between with a password that its owner did not choose.
  const verified = await keepingRegistration(database(), { id: pending, email }, () => auth().api.verifyEmailOTP({ body: { email, otp: code }, headers, returnHeaders: true }).catch(refuseCode));
  if (!verified) throw expired();
  // The code is already used, so this cannot stop the entry. Signing in completes the profile.
  await saveProfile(database(), person.id).catch(reportError);
  await recordSignIn(database(), person.id).catch(reportError);
  return claimBrowser(person.id, verified.response.token, headers, verified.headers);
}

export async function resendCode(input: unknown, pending: string | undefined, address: string): Promise<void> {
  const { email } = readFields(emailFields, input, check);
  if (!pending) throw expired();
  attempt(email, address);
  mayWrite(email, 'register');
  const person = await personWith(email);
  if (person && !person.emailVerified && person.id === pending) await sendCode(email);
}

/** Opens the session, unless the person has the two steps on: then it only remembers in a private cookie that the password was right. An email that is not verified answers as a wrong password: the difference would tell who has an account. */
export async function signIn(input: unknown, headers: Headers, address: string): Promise<{ next: 'home' | 'code'; rings?: boolean; cookies: Headers }> {
  const { email, password } = readFields(signInFields, input, check);
  attempt(email, address);
  const { headers: cookies, response } = await auth().api.signInEmail({ body: { email, password }, headers, returnHeaders: true }).catch((error) => {
    if (!['INVALID_EMAIL_OR_PASSWORD', 'EMAIL_NOT_VERIFIED'].includes(codeOf(error) ?? '')) throw error;
    throw new AppError('INVALID_CREDENTIALS', 'El correo o la contraseña no son correctos. Si no verificaste tu correo, crea tu cuenta de nuevo.');
  });
  if ('twoFactorRedirect' in response) return { next: 'code', cookies };
  return { next: 'home', ...(await entered(response.user.id, response.token, headers, cookies)) };
}
async function entered(userId: string, sessionToken: string | undefined, headers: Headers, cookies: Headers): Promise<Entry> {
  await saveProfile(database(), userId); // in case it failed when the email was verified
  await recordSignIn(database(), userId).catch(reportError); // the session is open: this cannot stop the entry
  return claimBrowser(userId, sessionToken, headers, cookies);
}

export async function secondStep(input: unknown, headers: Headers, address: string): Promise<Entry> {
  limits.address(address);
  const { userId, sessionToken, cookies } = await passSecondStep(input, headers);
  return entered(userId, sessionToken, headers, cookies);
}

/** The answer never says if the email has an account. */
export async function recover(input: unknown, address: string): Promise<void> {
  const { email } = readFields(emailFields, input, check);
  attempt(email, address);
  mayWrite(email, 'recover');
  // Who registers an email of somebody else must not leave their name and phone in the account that its owner recovers.
  if ((await personWith(email))?.emailVerified) await auth().api.requestPasswordResetEmailOTP({ body: { email } });
}

/** The code proves that the email is theirs. The new password closes every open session. */
export async function resetPassword(input: unknown, address: string): Promise<void> {
  const { email, code, password } = readFields(resetFields, input, check);
  attempt(email, address);
  await auth().api.resetPasswordEmailOTP({ body: { email, otp: code, password } }).catch(refuseCode);
}

/** The library hides a failure of the base, and the session would stay open for who has its cookie. */
export async function signOut(headers: Headers): Promise<Headers> {
  const { headers: cookies } = await auth().api.signOut({ headers, returnHeaders: true });
  if (await auth().api.getSession({ headers })) throw new Error('The session is still open');
  return cookies;
}
