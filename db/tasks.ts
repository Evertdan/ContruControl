import { sql } from 'drizzle-orm';
import { fromDrizzle, PgBoss } from 'pg-boss';
import type { Transaction } from './tenant';

/** What each background task needs. Ids only: the task reads the rest when it runs. */
export type Tasks = {
  'file.thumbnail': { organizationId: string; fileId: string };
  'quote.pdf': { organizationId: string; quoteId: string };
  'daily_log.pdf': { organizationId: string; logId: string };
  'receipt.pdf': { organizationId: string; receiptId: string };
  'estimate.pdf': { organizationId: string; estimateId: string };
  'collection.pdf': { organizationId: string; paymentId: string };
  'order.pdf': { organizationId: string; orderId: string };
  'notification.push': { organizationId: string; userId: string; deviceId: string; noticeIds: string[] };
  'notification.mail': { organizationId: string; userId: string; noticeIds: string[] };
  /** Tells an Admin what the plan charges next. */
  'renewal.mail': { organizationId: string; userId: string };
  /** Somebody else took the two steps away. It is of the account and not of a company, so leaving one or erasing it does not stop the email. */
  'two-steps.mail': { organizationId?: undefined; userId: string };
  /** `ask` is what the person asked for and may see, already checked. `person` is who asked, with the access they had. */
  'report.pdf': { organizationId: string; ask: object };
  'export.pdf': { organizationId: string; person: object; ask: object };
  /** Part 0 has the data; the next ones, the files after `after`. */
  'account.export': { organizationId: string; exportId: string; part: number; after: string | null };
};
export type TaskName = keyof Tasks;

// Waits 30 s, 1, 2, 4 and 8 min, more or less, before each of the 5 retries.
const retries = { retryLimit: 5, retryDelay: 30, retryBackoff: true, expireInSeconds: 300 };
const patient = { ...retries, retryLimit: 100, retryDelayMax: 1800 }; // two days: each half an hour after the first ones
const names: Record<TaskName, typeof retries> = { 'file.thumbnail': retries, 'quote.pdf': retries, 'daily_log.pdf': retries, 'receipt.pdf': retries, 'estimate.pdf': retries, 'collection.pdf': retries, 'order.pdf': retries, 'notification.push': retries, 'notification.mail': retries, 'renewal.mail': retries, 'two-steps.mail': patient, 'report.pdf': retries, 'account.export': retries, 'export.pdf': retries };

/** Saves a task in the transaction of the data that needs it: both are saved or neither is. */
export async function addTask<Name extends TaskName>(tx: Transaction, name: Name, data: Tasks[Name]): Promise<string> {
  const id = await new PgBoss({ db: fromDrizzle(tx, sql) }).send(name, data);
  if (!id) throw new Error(`Task ${name} was not saved`);
  return id;
}

/** Saves the task unless the one with this key was asked in the last 30 seconds: whoever waits asks many times. Doing it twice must be harmless. */
export async function addTaskOnce<Name extends TaskName>(tx: Transaction, name: Name, data: Tasks[Name], key: string): Promise<void> {
  // The queue counts in fixed slots of 30 seconds: two requests around the change of slot would both be saved.
  const { rows } = await tx.execute(sql`select 1 from pgboss.job where name = ${name} and singleton_key = ${key} and state <> 'cancelled' and created_on > now() - interval '30 seconds' limit 1`);
  if (rows.length === 0) await new PgBoss({ db: fromDrizzle(tx, sql) }).send(name, data, { singletonKey: key, singletonSeconds: 30 });
}

/** Whether a task of this kind with these data still waits, runs or will be tried again. */
export async function hasTask<Name extends TaskName>(tx: Transaction, name: Name, data: Partial<Tasks[Name]>): Promise<boolean> {
  const { rows } = await tx.execute(sql`select 1 from pgboss.job where name = ${name} and state in ('created', 'retry', 'active') and data @> ${JSON.stringify(data)}::jsonb limit 1`);
  return rows.length > 0;
}

/** Creates or updates the queue. It needs the admin role; the app can only use the queue. */
export async function installTasks(connectionString: string) {
  const boss = new PgBoss({ connectionString, max: 2, supervise: false, schedule: false });
  // Without a listener, a lost connection would stop the process instead of failing the next query.
  boss.on('error', () => {});
  await boss.start();
  try {
    for (const [name, options] of Object.entries(names)) {
      await boss.createQueue(name, options);
      await boss.updateQueue(name, options);
    }
  } finally {
    await boss.stop({ graceful: false });
  }
}

export const taskGrants = `
do $$ begin
  if exists (select from pg_roles where rolname = 'cc_app') then
    grant usage on schema pgboss to cc_app;
    grant select, insert, update, delete on all tables in schema pgboss to cc_app;
    grant usage, select on all sequences in schema pgboss to cc_app;
    grant execute on all functions in schema pgboss to cc_app;
  end if;
end $$`;
