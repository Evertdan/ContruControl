import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';

export const createDatabase = (connectionString: string) => {
  // Compiling a query takes longer than answering it: here they are many and short.
  const pool = new pg.Pool({ connectionString, options: '-c jit=off', max: 10, connectionTimeoutMillis: 3000, query_timeout: 10_000 });
  // An idle connection that drops must not stop the app; the next query opens another.
  pool.on('error', (error) => console.error(`PostgreSQL: ${error.message}`));
  return drizzle(pool);
};
export type Database = ReturnType<typeof createDatabase>;

let shared: Database | undefined;
/** Created on first use, so building the app needs no database. */
export const database = () => (shared ??= createDatabase(process.env.DATABASE_URL!));
