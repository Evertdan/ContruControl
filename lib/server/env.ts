import { z } from 'zod';

// Each story adds here the variables it starts to use, so the app never stops
// for a service that does not exist yet. The full list is in docs/12.
const schema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  APP_URL: z.url({ protocol: /^https?$/ }),
  // Without the storage, only the files stop working; a wrong address stops the start.
  STORAGE_ENDPOINT: z.union([z.literal(''), z.url({ protocol: /^https?$/ })]).optional(),
  // Without it, errors only stay in the server records.
  ERROR_MONITOR_DSN: z.union([z.literal(''), z.url({ protocol: /^https?$/ })]).optional(),
});

export type Env = z.infer<typeof schema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  const names = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
  throw new Error(`Variables de entorno faltantes o inválidas: ${names.join(', ')}. Revisa .env.example.`);
}
