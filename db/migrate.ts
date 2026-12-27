import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

const url = process.env.DATABASE_ADMIN_URL;
if (!url) throw new Error('Falta DATABASE_ADMIN_URL: las migraciones usan el rol administrador.');

const db = drizzle(url);
await migrate(db, { migrationsFolder: join(import.meta.dirname, 'migrations') });
await db.$client.end();
console.log('Migraciones aplicadas.');
