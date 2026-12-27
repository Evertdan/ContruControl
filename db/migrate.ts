import { applyMigrations } from './apply-migrations.ts';

const url = process.env.DATABASE_ADMIN_URL;
if (!url) throw new Error('Falta DATABASE_ADMIN_URL: las migraciones usan el rol administrador.');

await applyMigrations(url);
console.log('Migraciones aplicadas.');
