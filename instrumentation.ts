import type { Instrumentation } from 'next';

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') await import('./lib/server/start.ts');
}

// API routes report their own errors; this one receives those of the screens.
export const onRequestError: Instrumentation.onRequestError = async (error, _request, { routePath }) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { withContext } = await import('./lib/server/log.ts');
  const { reportError } = await import('./lib/server/monitor.ts');
  withContext({ request_id: crypto.randomUUID(), route: routePath }, () => reportError(error));
};
