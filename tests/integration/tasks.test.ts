import { sql } from 'drizzle-orm';
import { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { runTasks, type TaskHandler } from '@/core/tasks/application/run-tasks';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { queueInTrouble } from '@/db/queue-health';
import { addTask } from '@/db/tasks';
import type { Transaction } from '@/db/tenant';
import { createCompany } from './fixtures';

const adminUrl = process.env.INTEGRATION_DATABASE_ADMIN_URL!;
const appUrl = process.env.INTEGRATION_DATABASE_URL!;
const app = createDatabase(appUrl);
const admin = createDatabase(adminUrl);
beforeAll(() => applyMigrations(adminUrl));
beforeEach(() => admin.execute(sql`delete from pgboss.job`));
afterAll(() => Promise.all([app.$client.end(), admin.$client.end()]));

type Company = Awaited<ReturnType<typeof createCompany>>;
const add = (company: Company) => (tx: Transaction) => addTask(tx, 'file.thumbnail', { organizationId: company.id, fileId: company.project });
const jobs = async () => (await admin.execute(sql`select state::text, retry_count, retry_limit from pgboss.job`)).rows;
const places = async (company: Company) => (await company.run((tx) => tx.execute(sql`select location from projects where id = ${company.project}`))).rows[0]!.location;
/** Adds a mark each time, so a repeated effect shows. */
const mark = (company: Company) => async (tx: Transaction) => void (await tx.execute(sql`update projects set location = location || '+' where id = ${company.project}`));

async function attend(handler: TaskHandler<'file.thumbnail'>, until: () => Promise<void>, limitMs?: number) {
  const records: Record<string, unknown>[] = [];
  const output = vi.spyOn(process.stdout, 'write').mockImplementation((line) => {
    if (String(line).startsWith('{')) records.push(JSON.parse(String(line)));
    return true;
  });
  const tasks = await runTasks(app, appUrl, { 'file.thumbnail': handler }, { pollingIntervalSeconds: 0.5, limitMs });
  try {
    await vi.waitFor(until, { timeout: 10_000, interval: 100 });
  } finally {
    await tasks.stop();
    output.mockRestore();
  }
  return records.filter(({ event }) => event === 'task');
}

test('the task is saved with its data or not at all', async () => {
  const company = await createCompany(app);
  const failed = company.run(async (tx) => {
    await add(company)(tx);
    throw new Error('later step failed');
  });
  await expect(failed).rejects.toThrow('later step failed');
  expect(await jobs()).toEqual([]);
  await company.run(add(company));
  expect(await jobs()).toEqual([{ state: 'created', retry_count: 0, retry_limit: 5 }]);
});

test('a task runs for its company and leaves the record that the alerts read', async () => {
  const company = await createCompany(app);
  await company.run(add(company));
  const records = await attend(
    (data, save) => save(async (tx) => {
      expect(data).toEqual({ organizationId: company.id, fileId: company.project });
      await mark(company)(tx);
    }),
    async () => expect(await jobs()).toMatchObject([{ state: 'completed' }]),
  );
  expect(await places(company)).toBe('Puebla+');
  expect(records).toMatchObject([{ level: 'info', outcome: 'done', route: 'file.thumbnail', organization_id: company.id, wait_ms: expect.any(Number) }]);
});

test('a task that fails half way saves nothing, and its repetition saves once', async () => {
  const company = await createCompany(app);
  await company.run(add(company));
  let attempts = 0;
  const records = await attend(
    async (_data, save) => {
      attempts += 1;
      await save(async (tx) => {
        await mark(company)(tx);
        if (attempts === 1) throw new Error('half way');
      });
      // The process may also fail after saving; the task has already ended.
      throw new Error('after saving');
    },
    async () => {
      await admin.execute(sql`update pgboss.job set start_after = now() where state = 'retry'`);
      expect(await jobs()).toMatchObject([{ state: 'completed', retry_count: 1 }]);
    },
  );
  expect(attempts).toBe(2);
  expect(await places(company)).toBe('Puebla+');
  expect(records.map(({ outcome }) => outcome)).toEqual(['retry', 'done']);
});

test('an attempt that lost its task cannot save', async () => {
  const company = await createCompany(app);
  await company.run(add(company));
  await attend(
    async (_data, save) => {
      await admin.execute(sql`update pgboss.job set retry_count = retry_count + 1`);
      await save(mark(company));
    },
    async () => expect(await jobs()).toMatchObject([{ retry_count: 1 }]),
  );
  expect(await places(company)).toBe('Puebla');
});

test('after 5 retries it stays as failed and says so', async () => {
  const company = await createCompany(app);
  await company.run(add(company));
  let attempts = 0;
  const records = await attend(
    async () => {
      attempts += 1;
      throw new Error('always');
    },
    async () => {
      await admin.execute(sql`update pgboss.job set start_after = now() where state = 'retry'`);
      expect(await jobs()).toMatchObject([{ state: 'failed', retry_count: 5 }]);
    },
  );
  expect(attempts).toBe(6);
  expect(records.map(({ outcome }) => outcome)).toEqual(['retry', 'retry', 'retry', 'retry', 'retry', 'failed']);
});

test('a task that hangs is given up, says so and cannot save later', async () => {
  const company = await createCompany(app);
  await company.run(add(company));
  let late: Promise<unknown> | undefined;
  const records = await attend(
    async (_data, save, signal) => {
      await new Promise((resolve) => signal.addEventListener('abort', resolve));
      late = save(mark(company)).catch((error: Error) => error.message);
      await new Promise(() => {});
    },
    async () => expect(await jobs()).toMatchObject([{ state: 'retry' }]),
    300,
  );
  expect(records).toMatchObject([{ outcome: 'retry', duration_ms: expect.any(Number) }]);
  expect(await late).toBe('The task ran out of time');
  expect(await places(company)).toBe('Puebla');
});

test('the queue never keeps what an error quotes', async () => {
  const company = await createCompany(app);
  await company.run(add(company));
  await attend(
    async (_data, save) => save(async (tx) => void (await tx.execute(sql`select ${'secreto'}::int`))),
    async () => expect(await jobs()).toMatchObject([{ state: 'retry' }]),
  );
  const { output } = (await admin.execute(sql`select output::text from pgboss.job`)).rows[0]!;
  expect(output).toContain('22P02');
  expect(output).not.toMatch(/secreto|select/);
});

test('each retry waits longer', async () => {
  const boss = new PgBoss({ connectionString: adminUrl, migrate: false });
  try {
    await boss.start();
    expect(await boss.getQueue('file.thumbnail')).toMatchObject({ retryLimit: 5, retryDelay: 30, retryBackoff: true });
  } finally {
    await boss.stop({ graceful: false });
  }
});

test.each([
  ['waits its first minutes', `start_after = now() - interval '9 minutes'`, false],
  ['waits more than 10 minutes', `start_after = now() - interval '11 minutes'`, true],
  ['stopped without an end', `state = 'active', started_on = now() - interval '11 minutes'`, true],
  ['failed for good now', `state = 'failed', completed_on = now()`, true],
  ['failed for good before', `state = 'failed', completed_on = now() - interval '11 minutes'`, false],
  ['ended', `state = 'completed', start_after = now() - interval '1 hour', completed_on = now()`, false],
])('the watcher asks the queue about a task that %s', async (_name, change, trouble) => {
  const company = await createCompany(app);
  await company.run(add(company));
  await admin.execute(sql`update pgboss.job set ${sql.raw(change)}`);
  expect(await queueInTrouble(appUrl)).toBe(trouble);
});

test('without the database, the state of the queue is unknown', async () => {
  expect(await queueInTrouble('postgresql://nobody@127.0.0.1:1/none')).toBeUndefined();
});
