import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as EVENT } from '@/app/api/assets/[id]/events/route';
import { GET as ONE } from '@/app/api/assets/[id]/route';
import { POST as CREATE } from '@/app/api/assets/route';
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
type Piece = { id: string; version: number };
/** Changes a piece as this person sees it now. */
const change = async ({ id }: Piece, body: Record<string, unknown>) => read(await EVENT(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), version: (await get(id)).body.version, ...body }) }), context(id)));
const transfer = (to_location_id: string, more = {}) => ({ type: 'transfer', to_location_id, ...more });

test('a piece goes from one place to another and to somebody, and is only in one', async () => {
  const piece = (await create()).body;
  expect((await change(piece, transfer(site, { responsible_employee_id: luis, notes: 'Colado' }))).body).toMatchObject({ status: 'in_use', location: 'Casa de prueba', responsible: 'Luis Hernández' });
  expect((await change(piece, transfer(site))).body).toMatchObject({ status: 'available', location: 'Casa de prueba', responsible: null });
  expect((await change(piece, transfer(site))).body.error.fields).toEqual({ to_location_id: 'Ya está ahí. Elige otro lugar o a otra persona.' });
  expect((await change(piece, transfer(warehouse, { in_transit: true }))).body).toMatchObject({ status: 'in_transit', location: 'Bodega central' });
  expect((await change(piece, { type: 'repair', notes: 'No enciende' })).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: 'Esta herramienta va en camino. Registra primero su llegada.' });
  const { body } = await change(piece, transfer(warehouse));
  expect(body).toMatchObject({ status: 'available', location: 'Bodega central' });
  expect(body.history.map(({ type, from, to, to_status }: Record<string, string>) => [type, from, to, to_status])).toEqual([
    ['transferred', 'Bodega central', 'Bodega central', 'available'], ['transferred', 'Casa de prueba', 'Bodega central', 'in_transit'], ['transferred', 'Casa de prueba', 'Casa de prueba', 'available'],
    ['transferred', 'Bodega central', 'Casa de prueba', 'in_use'], ['created', null, 'Bodega central', 'available']]);
});

test('one that is repaired stays where it was until it comes back', async () => {
  const piece = (await create({ location_id: site, responsible_employee_id: luis })).body;
  expect((await change(piece, { type: 'repaired', to_location_id: site })).body.error.code).toBe('INVALID_TRANSITION');
  expect((await change(piece, { type: 'repair', notes: '' })).body.error.fields).toEqual({ notes: 'Escribe qué tiene, en al menos 3 letras.' });
  expect((await change(piece, { type: 'repair', notes: 'No enciende' })).body).toMatchObject({ status: 'in_repair', location: 'Casa de prueba', responsible: null });
  expect((await change(piece, transfer(warehouse))).body.error.message).toBe('Esta herramienta está en reparación. Registra primero que ya quedó.');
  expect((await change(piece, { type: 'repair', notes: 'Otra vez' })).body.error.code).toBe('INVALID_TRANSITION');
  expect((await change(piece, { type: 'repaired', to_location_id: warehouse })).body).toMatchObject({ status: 'available', location: 'Bodega central' });
});

test('two people that move the same piece at once do not split it, and a repeated request changes nothing', async () => {
  const piece = (await create()).body;
  const { version } = piece;
  const id = randomUUID();
  const answers = await Promise.all([change(piece, { version, id, ...transfer(site) }), change(piece, { version, ...transfer(warehouse, { responsible_employee_id: luis }) })]);
  expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
  const again = randomUUID();
  const { body } = await change(piece, { id: again, ...transfer(site, { responsible_employee_id: luis, notes: 'Mueve' }) });
  expect((await change(piece, { id: again, version: 1, ...transfer(site, { responsible_employee_id: luis, notes: 'Mueve' }) }))).toEqual({ status: 200, body });
  expect((await change(piece, { id: again, ...transfer(warehouse) })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
});

test('each project reads only its part, and who does not reach a place moves nothing there', async () => {
  const piece = (await create({ location_id: site })).body;
  await as('resident');
  expect((await change(piece, transfer(hidden))).status).toBe(404);
  await as('admin');
  await change(piece, { ...transfer(hidden), notes: 'Entregada en casa del cliente' });
  const lines = async (project: string) => (await run(sql`select summary from audit_log where entity_type = 'asset' and project_id = ${project} order by created_at`)).map(({ summary }) => summary);
  expect(await lines(company.project)).toEqual(['Agregó la herramienta Revolvedora 1 saco.', 'Sacó HER-0001 Revolvedora 1 saco de Casa de prueba.']);
  await as('resident');
  expect((await get(piece.id)).status).toBe(404);
  await as('admin');
  await change(piece, transfer(warehouse));
  await as('resident');
  const { history } = (await get(piece.id)).body;
  expect(history[0]).toMatchObject({ from: null, to: 'Bodega central' });
  // What was written about a project of others is not read either.
  expect(JSON.stringify(history)).not.toContain('Entregada');
  await as('accountant');
  expect((await change(piece, transfer(site))).status).toBe(403);
});
