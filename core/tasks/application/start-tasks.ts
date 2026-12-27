import { makeThumbnail } from '@/core/files/application/make-thumbnail';
import { database } from '@/db/client';
import { reportError } from '@/lib/server/monitor';
import { runTasks, type TaskHandlers } from './run-tasks';

// Each story adds here the work of its tasks.
const handlers: TaskHandlers = {
  'file.thumbnail': (data, save) => makeThumbnail(data, save),
};

/**
 * Runs with the server; a failure here does not stop the app. Closing the app does not wait for
 * the running tasks: the queue gives them up after 5 minutes and tries them again.
 */
export async function startTasks() {
  try {
    await runTasks(database(), process.env.DATABASE_URL!, handlers);
  } catch (error) {
    reportError(error);
  }
}
