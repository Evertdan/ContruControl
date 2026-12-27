import { z } from 'zod';

// Each story adds here the variables it starts to use, so the app never stops
// for a service that does not exist yet. The full list is in docs/12.
const vapidKey = (bytes: number) => z.string().refine((key) => key === '' || Buffer.from(key, 'base64url').length === bytes).optional();
const schema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  APP_URL: z.url({ protocol: /^https?$/ }),
  // Without the storage, only the files stop working; a wrong address stops the start.
  STORAGE_ENDPOINT: z.union([z.literal(''), z.url({ protocol: /^https?$/ })]).optional(),
  // Without them, only the notices in the phone stop working. One without the other stops the start.
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: vapidKey(65),
  VAPID_PRIVATE_KEY: vapidKey(32),
  // Erases for good the companies that closed 30 days ago. Off until a lawyer confirms how long to keep the data: docs/07.
  ERASE_CLOSED_ACCOUNTS: z.enum(['', 'on', 'off']).optional(),
  // Without it, errors only stay in the server records.
  ERROR_MONITOR_DSN: z.union([z.literal(''), z.url({ protocol: /^https?$/ })]).optional(),
}).refine((env) => !env.NEXT_PUBLIC_VAPID_PUBLIC_KEY === !env.VAPID_PRIVATE_KEY, { path: ['VAPID_PRIVATE_KEY'] }).refine((env) => !env.VAPID_PRIVATE_KEY || env.APP_URL.startsWith('https:'), { path: ['APP_URL'] });

export type Env = z.infer<typeof schema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  const names = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
  throw new Error(`Variables de entorno faltantes o inválidas: ${names.join(', ')}. Revisa .env.example.`);
}
