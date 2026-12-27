import { sql } from 'drizzle-orm';
import type { Database } from './client';

/** Milliseconds the database takes to answer; null when it does not. */
export async function measureDatabase(db: Database): Promise<number | null> {
  const start = performance.now();
  try {
    await db.execute(sql`select 1`);
    return performance.now() - start;
  } catch {
    return null;
  }
}
