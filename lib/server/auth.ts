import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { emailOTP, twoFactor } from 'better-auth/plugins';
import pg from 'pg';
import { sendMail } from './mail.ts';
import { reportError } from './monitor.ts';

export const CODE_MINUTES = 10;
const DAY = 86_400;
const dates = { createdAt: 'created_at', updatedAt: 'updated_at' };

/** `abcde-23456`, without the letters and numbers that look alike on paper. */
const recoveryCode = () => Array.from({ length: 10 }, (_, at) => (at === 5 ? '-' : '') + 'abcdefghjkmnpqrstuvwxyz23456789'[randomInt(31)]).join('');

/** Nobody waits for the email: the time of the answer would tell who has an account. */
const send = (to: string, subject: string, lines: string[]): void => void sendMail({ to, subject, text: lines.join('\n\n') }).catch(reportError);

function openPool(): pg.Pool {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5, connectionTimeoutMillis: 3000, query_timeout: 10_000 });
  // An idle connection that drops must not stop the app; the next query opens another.
  pool.on('error', reportError);
  return pool;
}

const quiet = new AsyncLocalStorage<true>();
/** Asks the library without reporting its failures: for who is already reporting another one. */
export const quietly = <T>(work: () => T): T => quiet.run(true, work);

/** The library is not published in the network: only core/access calls it, with our limits and our errors. */
const create = () =>
  betterAuth({
    appName: 'ContruControl',
    baseURL: process.env.APP_URL!,
    secret: process.env.BETTER_AUTH_SECRET!,
    database: openPool(),
    telemetry: { enabled: false },
    // Its messages may name people, so only the failures that it hides behind a general error are reported.
    logger: { level: 'error', log: (_level, _message, ...details) => { const failure = details.find((one) => one instanceof Error); if (failure && !quiet.getStore()) reportError(failure); } },
    advanced: { cookiePrefix: 'cc', useSecureCookies: process.env.APP_URL!.startsWith('https:'), database: { generateId: () => randomUUID() } },
    user: {
      modelName: 'auth_users',
      fields: { emailVerified: 'email_verified', ...dates },
      additionalFields: {
        phone: { type: 'string', required: true },
        termsVersion: { type: 'string', required: true, fieldName: 'terms_version' },
        termsAcceptedAt: { type: 'date', required: true, fieldName: 'terms_accepted_at' },
        termsIp: { type: 'string', required: true, fieldName: 'terms_ip' },
        termsHash: { type: 'string', required: true, fieldName: 'terms_hash' },
        acceptsPromotions: { type: 'boolean', required: true, fieldName: 'accepts_promotions' },
      },
    },
    session: {
      modelName: 'auth_sessions',
      fields: { userId: 'user_id', expiresAt: 'expires_at', ipAddress: 'ip_address', userAgent: 'user_agent', ...dates },
      additionalFields: { activeOrganizationId: { type: 'string', required: false, input: false, fieldName: 'active_organization_id' } },
      expiresIn: 7 * DAY,
      disableSessionRefresh: true,
    },
    account: {
      modelName: 'auth_accounts',
      fields: { userId: 'user_id', accountId: 'account_id', providerId: 'provider_id', accessToken: 'access_token', refreshToken: 'refresh_token', idToken: 'id_token', accessTokenExpiresAt: 'access_token_expires_at', refreshTokenExpiresAt: 'refresh_token_expires_at', ...dates },
    },
    // Asking with a session that ended would delete it, and the phone would go silent with it. Only closing it does that.
    databaseHooks: { session: { delete: { before: async ({ expiresAt }, context) => context?.path !== '/get-session' || expiresAt > new Date() } } },
    verification: { modelName: 'auth_verifications', fields: { expiresAt: 'expires_at', ...dates } },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      revokeSessionsOnPasswordReset: true,
      onExistingUserSignUp: async ({ user }) =>
        send(user.email, 'Ya tienes una cuenta en ContruControl', ['Alguien intentó crear una cuenta con este correo, que ya tiene una.', 'Si fuiste tú, entra con tu contraseña o recupérala desde la pantalla de acceso. Si no, no tienes que hacer nada.']),
    },
    emailVerification: { sendOnSignUp: false, sendOnSignIn: false, autoSignInAfterVerification: true },
    plugins: [
      emailOTP({
        expiresIn: CODE_MINUTES * 60,
        // With our key: without it, whoever reads the base could try the million codes.
        storeOTP: { hash: async (code) => createHmac('sha256', process.env.BETTER_AUTH_SECRET!).update(code).digest('base64url') },
        allowedAttempts: 5,
        sendVerificationOTP: async ({ email, otp, type }) => {
          const [subject, use] = type === 'forget-password' ? ['Código para cambiar tu contraseña', 'cambiar tu contraseña'] : ['Código para verificar tu correo', 'terminar de crear tu cuenta'];
          send(email, `${subject}: ${otp}`, [`Tu código para ${use} es ${otp}.`, `Vence en ${CODE_MINUTES} minutos. No lo compartas con nadie.`, 'Si no lo pediste, ignora este correo.']);
        },
      }),
      // It keeps the key and the recovery codes encrypted with our secret. It only stops who enters with a password: any other way to open a session has to ask for the second step itself.
      twoFactor({
        issuer: 'ContruControl',
        backupCodeOptions: { customBackupCodesGenerate: () => Array.from({ length: 10 }, recoveryCode) },
        schema: {
          user: { fields: { twoFactorEnabled: 'two_factor_enabled' } },
          twoFactor: { modelName: 'auth_two_factors', fields: { userId: 'user_id', backupCodes: 'recovery_codes', failedVerificationCount: 'failed_count', lockedUntil: 'locked_until' } },
        },
      }),
    ],
  });

let shared: ReturnType<typeof create> | undefined;
/** Created on first use, so building the app needs neither the database nor the secret. */
export const auth = () => (shared ??= create());
