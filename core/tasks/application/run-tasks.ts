import { sql } from 'drizzle-orm';
import { fromDrizzle, PgBoss } from 'pg-boss';
import type { Database } from '@/db/client';
import type { TaskName, Tasks } from '@/db/tasks';
import { withOrganization, type Transaction } from '@/db/tenant';
import { describeError, log, withContext } from '@/lib/server/log';
import { reportError } from '@/lib/server/monitor';

type Save = (work: (tx: Transaction) => Promise<void>) => Promise<void>;
/**
 * Does the slow part first and then calls `save` once with its changes. They are saved together
 * with the end of the task, so repeating a task never repeats what it saved. `signal` says that
 * the time ran out: pass it to anything that may hang.
 */
export type TaskHandler<Name extends TaskName> = (data: Tasks[Name], save: Save, signal: AbortSignal) => Promise<void>;
export type TaskHandlers = { [Name in TaskName]?: TaskHandler<Name> };

/** Attends the tasks until `stop`, which lets the running ones finish. */
export async function runTasks(db: Database, connectionString: string, handlers: TaskHandlers, { pollingIntervalSeconds = 2, limitMs = 240_000 } = {}) {
  // The app role does not own the queue: it neither creates nor rebuilds it.
  const boss = new PgBoss({ connectionString, max: 4, migrate: false, createSchema: false, schedule: false, reindex: false });
  boss.on('error', reportError);
  // The database may not answer yet; the app goes on and the tasks wait.
  await boss.start({ attempts: 1000 });

  const attend = async <Name extends TaskName>(name: Name, handler: TaskHandler<Name>) => {
    await boss.work<Tasks[Name], void, { includeMetadata: true; pollingIntervalSeconds: number }>(name, { includeMetadata: true, pollingIntervalSeconds }, async ([job]) => {
      const { id, data, retryCount, retryLimit, startAfter, startedOn } = job!;
      await withContext({ request_id: id, route: name, organization_id: data.organizationId }, async () => {
        const started = performance.now();
        const wait_ms = Math.max(0, startedOn.getTime() - startAfter.getTime());
        const end = (level: 'info' | 'error', outcome: 'done' | 'retry' | 'failed') => log(level, 'task', { outcome, wait_ms, duration_ms: Math.round(performance.now() - started) });
        let saved = false;
        const save: Save = async (work) => {
          signal.throwIfAborted();
          await withOrganization(db, data.organizationId!, async (tx) => {
            await work(tx);
            const { affected } = await boss.complete(name, { id, retryCount }, null, { db: fromDrizzle(tx, sql) });
            // Another attempt has it: that one saves.
            if (affected !== 1) throw new Error('The task belongs to another attempt');
          });
          saved = true;
        };
        // Shorter than the limit of the queue, so a task that hangs still leaves its record.
        const timeout = new AbortController();
        const { signal } = timeout;
        const timer = setTimeout(() => timeout.abort(new Error('The task ran out of time')), limitMs);
        const ranOut = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
        try {
          await Promise.race([handler(data, save, signal), ranOut]);
          end('info', 'done');
        } catch (error) {
          reportError(error);
          // What it saved ended the task, whatever failed later.
          if (saved) return end('info', 'done');
          end('error', retryCount < retryLimit ? 'retry' : 'failed');
          // The queue keeps the error it receives, and its message can quote what a person typed.
          const { type, code } = describeError(error);
          throw new Error([type, code].filter(Boolean).join(' '));
        } finally {
          clearTimeout(timer);
        }
      });
    });
  };
  // Each handler is the one of its name, which the types cannot follow through the entries.
  for (const [name, handler] of Object.entries(handlers)) await attend(name as TaskName, handler as TaskHandler<TaskName>);
  return { stop: () => boss.stop({ graceful: true, timeout: 20_000 }) };
}
