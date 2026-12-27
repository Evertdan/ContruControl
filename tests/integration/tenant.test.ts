import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { withOrganization } from '@/db/tenant';

const app = createDatabase(process.env.INTEGRATION_DATABASE_URL!);
const a = randomUUID();
const b = randomUUID();
const file = { [a]: randomUUID(), [b]: randomUUID() };

const insertFile = (owner: string, id: string) =>
  sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes) values (${id}, ${owner}, 'user', ${id}, 'recibo.png', 'image/png', 1)`;
const link = (owner: string, fileId: string) =>
  sql`insert into file_links (id, organization_id, created_by, file_id, entity_type, entity_id) values (${randomUUID()}, ${owner}, 'user', ${fileId}, 'expense', ${randomUUID()})`;
/** PostgreSQL error code of a query that must fail. */
const code = (query: Promise<unknown>) => query.then(() => 'none', (error) => error.cause?.code);

beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  for (const id of [a, b]) {
    await app.execute(sql`insert into organizations (id, clerk_org_id, name) values (${id}, ${id}, 'Constructora ficticia')`);
    await withOrganization(app, id, (tx) => tx.execute(insertFile(id, file[id]!)));
  }
});
afterAll(() => app.$client.end());

test('a company only reads its own rows', async () => {
  const { rows } = await withOrganization(app, a, (tx) => tx.execute(sql`select id from files`));
  expect(rows).toEqual([{ id: file[a] }]);
});
test('without a company nothing is visible, not even after another request used the connection', async () => {
  expect((await app.execute(sql`select id from files`)).rows).toEqual([]);
});
test('a company cannot write, change or delete rows of another one', async () => {
  expect(await code(withOrganization(app, a, (tx) => tx.execute(insertFile(b, randomUUID()))))).toBe('42501');
  const changed = await withOrganization(app, a, async (tx) => [
    (await tx.execute(sql`update files set original_name = 'x' where id = ${file[b]}`)).rowCount,
    (await tx.execute(sql`delete from files where id = ${file[b]}`)).rowCount,
  ]);
  expect(changed).toEqual([0, 0]);
});
test('a reference to a record of another company is rejected', async () => {
  expect(await code(withOrganization(app, a, (tx) => tx.execute(link(a, file[b]!))))).toBe('23503');
  expect(await code(withOrganization(app, a, (tx) => tx.execute(link(a, file[a]!))))).toBe('none');
});
test('an edit raises the version and the audit log cannot change', async () => {
  const { rows } = await withOrganization(app, a, (tx) => tx.execute(sql`update files set width = 10 where id = ${file[a]} returning version`));
  expect(rows).toEqual([{ version: 2 }]);
  const id = randomUUID();
  await withOrganization(app, a, (tx) =>
    tx.execute(sql`insert into audit_log (id, organization_id, created_by, action, entity_type, entity_id, summary) values (${id}, ${a}, 'user', 'create', 'file', ${id}, 'Alta')`));
  expect(await code(withOrganization(app, a, (tx) => tx.execute(sql`delete from audit_log where id = ${id}`)))).toBe('23001');
});
