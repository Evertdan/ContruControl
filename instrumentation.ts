import type { Instrumentation } from 'next';

export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (process.env.NODE_ENV === 'production') (await import('./lib/server/private-output.ts')).hideErrorData();
  await import('./lib/server/start.ts');
  const { startTasks } = await import('./core/tasks/application/start-tasks.ts');
  void startTasks();
  const { applyOften } = await import('./core/access/application/lost-two-steps.ts');
  applyOften();
}

// API routes report their own errors; this one receives those of the screens.
export const onRequestError: Instrumentation.onRequestError = async (error, { headers }, { routePath }) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { reportScreenError } = await import('./lib/server/screen-error.ts');
  void reportScreenError(error, routePath, headers.cookie?.toString()); // the answer does not wait for it
};
