import { AsyncLocalStorage } from 'node:async_hooks';

/** The only fields a record can have. Names, amounts, addresses and request bodies have no place. */
export type LogFields = {
  request_id?: string;
  user_id?: string;
  organization_id?: string;
  route?: string;
  method?: string;
  status?: number;
  duration_ms?: number;
  error_type?: string;
  /** PostgreSQL or system code, such as 23505 or ECONNREFUSED. */
  code?: string;
  constraint?: string;
  at?: string;
  /** How a sync operation or a background task ended, and how long the task waited. */
  outcome?: 'applied' | 'rejected' | 'done' | 'retry' | 'failed';
  wait_ms?: number;
  /** What each step of a new quote took. */
  quote_steps?: { seconds: number; taps: number }[];
  /** Names of the alerts of guide 12, and the monthly availability. */
  alerts?: string[];
  availability?: number;
};
type Context = Pick<LogFields, 'request_id' | 'user_id' | 'organization_id' | 'route'>;

// Next.js can load this file more than once; every copy must see the same request.
const shared = globalThis as { ccRequest?: AsyncLocalStorage<Context> };
const current = (shared.ccRequest ??= new AsyncLocalStorage<Context>());

export const version = process.env.APP_VERSION ?? 'local';
export const withContext = <T>(context: Context, work: () => T): T => current.run(context, work);
export const requestContext = (): Context => current.getStore() ?? {};

/** Adds who is asking to every later record of this request. Internal ids only. */
export function identify(who: Pick<Context, 'user_id' | 'organization_id'>) {
  Object.assign(requestContext(), who);
}

export function log(level: 'info' | 'error', event: string, fields: LogFields = {}) {
  process.stdout.write(`${JSON.stringify({ time: new Date().toISOString(), level, event, version, ...requestContext(), ...fields })}\n`);
}

export type Frame = { function: string; filename: string; lineno: number; colno: number };

const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** Describes an error without its message, which can quote what a person typed. */
export function describeError(error: unknown) {
  const { name, message, stack, code, constraint, cause } = (error instanceof Error ? error : {}) as Error & Record<string, unknown>;
  const calls = (stack ?? '').replace(text(message) || '\0', '').split('\n');
  const frames: Frame[] = calls.flatMap((line) => {
    const match = /^\s+at (?:(.+?) \()?(?:file:\/\/)?((?:\/|node:).+?):(\d+):(\d+)\)?$/.exec(line);
    return match ? [{ function: match[1] ?? '?', filename: match[2]!, lineno: Number(match[3]), colno: Number(match[4]) }] : [];
  });
  // Drizzle wraps the PostgreSQL error, which is the one that has the code.
  const inner = (cause ?? {}) as Record<string, unknown>;
  return { type: name ?? 'Unknown', code: text(code) ?? text(inner.code), constraint: text(constraint) ?? text(inner.constraint), frames };
}
