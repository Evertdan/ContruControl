import { z } from 'zod';
import { parseRfc } from '@/core/shared/contact';
import { isDay } from '@/core/shared/dates';

// Each story adds here the variables it starts to use, so the app never stops
// for a service that does not exist yet. The full list is in docs/12.
const vapidKey = (bytes: number) => z.string().refine((key) => key === '' || Buffer.from(key, 'base64url').length === bytes).optional();
const schema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  APP_URL: z.url({ protocol: /^https?$/ }),
  // It signs the sessions: a short one could be guessed.
  BETTER_AUTH_SECRET: z.string().min(32),
  // Without it, nobody receives the codes to register or to recover the access.
  SMTP_URL: z.union([z.literal(''), z.url({ protocol: /^smtps?$/ })]).optional(),
  MAIL_FROM: z.string().optional(),
  // Without the storage, only the files stop working; a wrong address stops the start.
  STORAGE_ENDPOINT: z.union([z.literal(''), z.url({ protocol: /^https?$/ })]).optional(),
  // Without them, only the notices in the phone stop working. One without the other stops the start.
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: vapidKey(65),
  VAPID_PRIVATE_KEY: vapidKey(32),
  // Without them, nobody can pay a plan. `fake` charges nothing, so it only works where there is demonstration data.
  BILLING_SECRET_KEY: z.string().regex(/^((sk|rk)_\w+|fake)?$/).optional(),
  BILLING_WEBHOOK_SECRET: z.string().optional(),
  DEMO_DATA: z.string().optional(),
  // Erases for good the companies that closed 30 days ago. Off until a lawyer confirms how long to keep the data: docs/07.
  ERASE_CLOSED_ACCOUNTS: z.enum(['', 'on', 'off']).optional(),
  // Without all of them (docs/12) the legal texts are a draft and nobody registers in production.
  LEGAL_RFC: z.string().refine((rfc) => rfc === '' || parseRfc(rfc) !== undefined).optional(),
  LEGAL_EMAIL: z.union([z.literal(''), z.email()]).optional(),
  LEGAL_DATE: z.string().refine((day) => day === '' || isDay(day)).optional(),
  // Without it, errors only stay in the server records.
  ERROR_MONITOR_DSN: z.union([z.literal(''), z.url({ protocol: /^https?$/ })]).optional(),
}).refine((env) => !env.NEXT_PUBLIC_VAPID_PUBLIC_KEY === !env.VAPID_PRIVATE_KEY, { path: ['VAPID_PRIVATE_KEY'] }).refine((env) => !env.VAPID_PRIVATE_KEY || env.APP_URL.startsWith('https:'), { path: ['APP_URL'] })
  .refine((env) => !env.BILLING_SECRET_KEY === !env.BILLING_WEBHOOK_SECRET, { path: ['BILLING_WEBHOOK_SECRET'] })
  .refine((env) => env.BILLING_SECRET_KEY !== 'fake' || env.DEMO_DATA === 'yes', { path: ['BILLING_SECRET_KEY'] })
  // Without a sender the services reject the emails.
  .refine((env) => !env.SMTP_URL || env.MAIL_FROM, { path: ['MAIL_FROM'] });

export type Env = z.infer<typeof schema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  const names = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
  throw new Error(`Variables de entorno faltantes o inválidas: ${names.join(', ')}. Revisa .env.example.`);
}
