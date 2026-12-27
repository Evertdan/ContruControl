import { database, type Database } from '@/db/client';
import { measureDatabase } from '@/db/system';
import { describeSystem } from '../domain/status';

export async function checkSystem(db: Database = database()) {
  return describeSystem(await measureDatabase(db), new Date().toISOString());
}
