import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST } from '@/app/api/account/export/route';
import { makeAccountPart } from '@/core/account/application/export-account';
import { fileServices } from '@/core/files/application/files';
import type { Role } from '@/core/shared/permissions';
import { exported, internal } from '@/db/account';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import type { Tasks } from '@/db/tasks';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';
import { startStorage } from './storage';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let files: Awaited<ReturnType<typeof startStorage>>;
let company: Awaited<ReturnType<typeof createCompany>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  files = await startStorage();
  for (const [name, value] of Object.entries({ DATABASE_URL: url, ...files.variables })) vi.stubEnv(name, value);
});
beforeEach(async () => {
  company = await createCompany(db);
  await as('admin');
});
afterAll(async () => { await db.$client.end(); files?.stop(); });

const as = async (role: Role) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const ask = async (id: string) => { const answer = await POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id }) })); return { status: answer.status, body: await answer.json() }; };
/** Runs the tasks of the copy, one after another, as the queue does. */
async function make(exportId: string) {
  for (let part = 0; ; part += 1) {
    const [job] = await run(sql`select data from pgboss.job where name = 'account.export' and data ->> 'exportId' = ${exportId} and (data ->> 'part')::int = ${part}`);
    if (!job) return;
    await makeAccountPart(job.data as Tasks['account.export'], (work) => company.run(work), fileServices(), 10);
  }
}
const open = async ({ url: place }: { url: string }) => unzipSync(new Uint8Array(await (await fetch(place)).arrayBuffer()));
async function addFile(name: string, content: string, isLost = false) {
  const [id, key] = [randomUUID(), `files/${company.id}/${randomUUID()}`];
  await run(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, status) values (${id}, ${company.id}, 'user', ${key}, ${name}, 'image/jpeg', ${content.length}, 'ready')`);
  if (!isLost) await files.storage.write(key, new TextEncoder().encode(content), 'image/jpeg');
  return id;
}

test('every table of a company goes in the copy or is known to be internal', async () => {
  const tables = await run(sql`select c.table_name from information_schema.columns c join information_schema.tables t using (table_schema, table_name) where c.table_schema = 'public' and c.column_name = 'organization_id' and t.table_type = 'BASE TABLE'`);
  expect([...Object.keys(exported).filter((name) => name !== 'organizations'), ...internal].sort()).toEqual(tables.map((one) => one.table_name).sort());
});

test('the owner takes the data and the files, with nothing of others and no keys', async () => {
  const other = await createCompany(db);
  await other.run((tx) => tx.execute(sql`update projects set name = 'Obra de otra empresa'`));
  await run(sql`update projects set contract_cents = 53125050, name = '=1+1'`);
  const kept = [await addFile('losa/norte.jpg', '123456'), await addFile('muro.jpg', '7890123'), await addFile('perdida.jpg', '1', true)];
  const id = randomUUID();
  expect(await ask(id)).toEqual({ status: 202, body: { status: 'pending' } });
  expect((await ask(id)).status).toBe(202); // asking again does not start another
  await make(id);
  const { status, body } = await ask(id);
  expect(status).toBe(200);
  const [data, ...parts] = await Promise.all(body.parts.map(open));
  expect(body.parts[0].name).toBe('Datos.zip');
  expect(parts.length).toBeGreaterThan(1); // they did not fit in one
  expect(Object.keys(data)).toHaveLength(Object.keys(exported).length + 1);
  const texts = Object.fromEntries(Object.entries(data as Record<string, Uint8Array>).map(([name, bytes]) => [name, strFromU8(bytes)]));
  const [titles, project, ...rest] = texts['Obras.csv']!.trim().split('\r\n').map((line) => line.split(','));
  expect(rest).toEqual([]);
  expect(project![titles!.indexOf('contract')]).toBe('531250.50');
  expect(project![titles!.indexOf('name')]).toBe("'=1+1");
  expect(texts['LÉEME.txt']).toContain('Los importes están en pesos.');
  expect(Object.values(texts).join()).not.toMatch(/otra empresa|storage_key|token_hash|clerk_org_id/);
  const all = Object.assign({}, ...parts) as Record<string, Uint8Array>;
  expect(strFromU8(all[`${kept[0]} losa_norte.jpg`]!)).toBe('123456');
  expect(strFromU8(all[`${kept[1]} muro.jpg`]!)).toBe('7890123');
  expect(strFromU8(all['No encontrados.txt']!)).toContain('perdida.jpg');
  expect(await run(sql`select summary from audit_log where action = 'organization.export'`)).toEqual([{ summary: 'Pidió una copia de todos los datos de la empresa.' }]);
});

test('a copy that failed starts again when it is asked for', async () => {
  const id = randomUUID();
  await ask(id);
  const waiting = () => run(sql`select data ->> 'part' as part from pgboss.job where name = 'account.export' and data ->> 'exportId' = ${id} and state = 'created'`);
  await run(sql`update pgboss.job set state = 'failed' where name = 'account.export' and data ->> 'exportId' = ${id}`);
  expect([(await ask(id)).status, (await ask(id)).status]).toEqual([202, 202]);
  expect(await waiting()).toEqual([{ part: '0' }]);
});

test('only an admin asks for it, three times a day, even after the plan ended', async () => {
  for (const role of ['manager', 'resident', 'accountant'] as const) {
    await as(role);
    expect((await ask(randomUUID())).status).toBe(403);
  }
  await as('admin');
  await run(sql`insert into subscriptions (id, organization_id, created_by, plan, status, trial_ends_at) values (${randomUUID()}, ${company.id}, 'system', 'trial', 'trialing', now() - interval '1 day')`);
  expect((await ask('x')).status).toBe(422);
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  for (const id of ids) expect((await ask(id)).status).toBe(202);
  expect((await ask(randomUUID())).body.error.code).toBe('RATE_LIMITED');
  expect((await ask(ids[0]!)).status).toBe(202);
});
