import pg from 'pg';
import { describeError, log } from '../lib/server/log.ts';

/**
 * Whether a background task failed for good in the last 10 minutes or has waited more than that.
 * It asks the queue, so it also sees a task whose process died or that nobody attends.
 * Without an answer from the database it is unknown.
 */
export async function queueInTrouble(connectionString: string): Promise<boolean | undefined> {
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 3000, query_timeout: 5000 });
  client.on('error', () => {});
  try {
    await client.connect();
    const { rows } = await client.query(`
      select exists (
        select from pgboss.job
        where (state = 'failed' and completed_on > now() - interval '10 minutes')
          or (state in ('created', 'retry') and start_after < now() - interval '10 minutes')
          or (state = 'active' and started_on < now() - interval '10 minutes')
      ) as trouble`);
    return rows[0].trouble;
  } catch (error) {
    const { type, code } = describeError(error);
    log('error', 'queue_not_checked', { error_type: type, code });
    return undefined;
  } finally {
    await client.end().catch(() => {});
  }
}
