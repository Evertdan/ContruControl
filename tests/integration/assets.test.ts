import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as ONE, PATCH } from '@/app/api/assets/[id]/route';
import { GET as LIST, POST as CREATE } from '@/app/api/assets/route';
import { GET as DASHBOARD } from '@/app/api/dashboard/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let [company, warehouse, site, hidden, luis] = [] as unknown as [Awaited<ReturnType<typeof createCompany>>, string, string, string, string];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  const other = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${other}, organization_id, 'user', client_id, 'Obra ajena', location, 100, 0.16, start_date, 30 from projects where id = ${company.project}`);
  const placeOf = async (project: string) => (await run(sql`select id from inventory_locations where project_id = ${project}`))[0]!.id as string;
  [site, hidden] = [await placeOf(company.project), await placeOf(other)];
  warehouse = await add('inventory_locations', { name: 'Bodega central', kind: 'warehouse' });
  luis = await add('employees', { name: 'Luis Hernández', category: 'Oficial', daily_wage_cents: 400_00 });
  await as('manager');
});
afterAll(() => db.$client.end());

const as = async (role: Role) => { const session = await signIn(company, role, [company.project]); vi.mocked(currentIdentity).mockResolvedValue(session); return session; };
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function add(table: string, fields: Record<string, unknown>): Promise<string> {
  const id = randomUUID();
  const all = { id, organization_id: company.id, created_by: 'user', ...fields };
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(Object.keys(all).map((name) => sql.identifier(name)), sql`, `)}) values (${sql.join(Object.values(all).map((value) => sql`${value}`), sql`, `)})`);
  return id;
}
const read = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const create = async (more: Record<string, unknown> = {}) => read(await CREATE(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), name: 'Revolvedora 1 saco', serial_number: 'RV-88', value_cents: 15_000_00, location_id: warehouse, ...more }) })));
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const get = async (id: string) => read(await ONE(new Request('https://app.test/'), context(id)));
const edit = async (id: string, body: object) => read(await PATCH(new Request('https://app.test/', { method: 'PATCH', body: JSON.stringify(body) }), context(id)));
const list = async (query = '') => read(await LIST(new Request(`https://app.test/${query}`)));
const names = async (query = '') => (await list(query)).body.data.map(({ name }: { name: string }) => name);

test('each piece has its own code, where it is and who has it', async () => {
  const { status, body } = await create({ location_id: site, responsible_employee_id: luis });
  expect(status).toBe(201);
  expect(body).toMatchObject({ code: 'HER-0001', name: 'Revolvedora 1 saco', serial_number: 'RV-88', value_cents: 15_000_00, status: 'in_use', location: 'Casa de prueba', location_kind: 'project', responsible: 'Luis Hernández', history: [{ type: 'created', from: null, to: 'Casa de prueba', responsible: 'Luis Hernández' }] });
  expect(body.since).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect((await create()).body).toMatchObject({ code: 'HER-0002', status: 'available', responsible: null });
  expect((await get(body.id)).body).toEqual(body);
  expect(await run(sql`select project_id, summary from audit_log where entity_type = 'asset' order by created_at`)).toEqual([{ project_id: company.project, summary: 'Agregó la herramienta Revolvedora 1 saco.' }, { project_id: null, summary: 'Agregó la herramienta Revolvedora 1 saco.' }]);
  company = await createCompany(db);
  await as('admin');
  expect((await get(body.id)).status).toBe(404);
  expect((await create({ location_id: (await run(sql`select id from inventory_locations`))[0]!.id })).body.code).toBe('HER-0001');
});

test('the same request sent twice saves one piece, and two at once have different codes', async () => {
  const id = randomUUID();
  expect((await Promise.all([create({ id }), create({ id })])).map(({ status }) => status).sort()).toEqual([200, 201]);
  expect((await create({ id, location_id: site })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  const codes = (await Promise.all([create(), create(), create()])).map(({ body }) => body.code);
  expect(codes.sort()).toEqual(['HER-0002', 'HER-0003', 'HER-0004']);
});

test('a piece needs its data, a place that is open and somebody who works here', async () => {
  expect((await create({ name: '', value_cents: -1, location_id: 'x' })).body.error.fields).toMatchObject({ value_cents: 'Escribe un valor de cero o más.', location_id: 'Elige una bodega u obra.' });
  expect((await create({ location_id: hidden })).status).toBe(404);
  const gone = await add('employees', { name: 'Ana', category: 'Oficial', daily_wage_cents: 400_00, status: 'terminated', terminated_on: '2026-01-10' });
  expect((await create({ responsible_employee_id: gone })).body.error.fields).toEqual({ responsible_employee_id: 'Elige a alguien que trabaje en la empresa.' });
  await run(sql`update projects set status = 'suspended', status_changed_at = now() where id = ${company.project}`);
  expect((await create({ location_id: site })).body.error.code).toBe('INVALID_TRANSITION');
  expect(await names()).toEqual([]);
});

test('the list is filtered by name, code, place and state, page by page', async () => {
  await create({ name: 'Rotomartillo', serial_number: null });
  await create({ location_id: site, responsible_employee_id: luis });
  await add('assets', { name: 'Vibrador', status: 'retired', code: 'HER-0099' });
  expect([await names(), await names('?q=her-0001'), await names('?q=rv-88'), await names(`?location_id=${site}`), await names('?status=available'), await names('?status=retired')]).toEqual([['Revolvedora 1 saco', 'Rotomartillo'], ['Rotomartillo'], ['Revolvedora 1 saco'], ['Revolvedora 1 saco'], ['Rotomartillo'], ['Vibrador']]);
  const { next_cursor } = (await list('?limit=1')).body;
  expect(await names(`?limit=1&cursor=${next_cursor}`)).toEqual(['Rotomartillo']);
  expect((await list('?status=lost')).status).toBe(422);
  const panel = async (query = '') => (await (await DASHBOARD(new Request(`https://app.test/${query}`))).json()).equipment;
  expect([await panel(), await panel(`?project_id=${company.project}`)]).toMatchObject([{ available: 1, in_use: 1 }, { available: 0, in_use: 1 }]);
});

test('its data is edited only over the current version', async () => {
  const { id, version } = (await create()).body;
  const data = { name: 'Revolvedora 2 sacos', serial_number: null, value_cents: 18_000_00 };
  expect((await edit(id, { version, ...data })).body).toMatchObject({ ...data, code: 'HER-0001', location: 'Bodega central' });
  expect((await edit(id, { version, ...data, name: 'Otra' })).body.error.code).toBe('VERSION_CONFLICT');
  expect((await edit(id, { version: version + 1, name: 'Otra', value_cents: 0 })).status).toBe(422);
  const retired = await add('assets', { name: 'Vibrador', status: 'retired', code: 'HER-0099' });
  expect((await edit(retired, { version: 1, ...data })).body.error.code).toBe('INVALID_TRANSITION');
});

test('each role sees the pieces that it reaches, and only who sees costs knows what they are worth', async () => {
  const mine = (await create({ location_id: site })).body;
  const other = await add('assets', { name: 'Ajena', location_id: hidden, code: 'HER-0050' });
  await as('resident');
  expect(await names()).toEqual(['Revolvedora 1 saco']);
  expect('value_cents' in (await get(mine.id)).body).toBe(false);
  expect([(await get(other)).status, (await create()).status, (await edit(mine.id, { version: mine.version, name: 'X', value_cents: 0 })).status]).toEqual([404, 403, 403]);
  await as('accountant');
  expect((await get(other)).body.value_cents).toBe(0);
});

test('the list says which photo of each piece is ready to show', async () => {
  const { body } = await create();
  const [pending, ready] = [randomUUID(), randomUUID()];
  for (const [file, status] of [[pending, 'pending'], [ready, 'ready']] as const) {
    await run(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, sha256, status) values (${file}, ${company.id}, 'user', ${file}, 'foto.jpg', 'image/jpeg', 10, ${'a'.repeat(64)}, ${status})`);
    await run(sql`insert into file_links (id, organization_id, created_by, file_id, entity_type, entity_id) values (${randomUUID()}, ${company.id}, 'user', ${file}, 'asset', ${body.id})`);
  }
  await create({ name: 'Sin foto' });
  expect((await list()).body.data.map(({ photo_id }: { photo_id: string | null }) => photo_id)).toEqual([ready, null]);
});
