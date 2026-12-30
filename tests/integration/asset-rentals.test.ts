import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as EVENT } from '@/app/api/assets/[id]/events/route';
import { POST as RENT } from '@/app/api/assets/[id]/rentals/route';
import { POST as RETURN } from '@/app/api/assets/[id]/return/route';
import { GET as ONE } from '@/app/api/assets/[id]/route';
import { GET as LIST, POST as CREATE } from '@/app/api/assets/route';
import { getAuthContext } from '@/core/access/application/get-auth-context';
import { cancelReceivable } from '@/core/finance/application/cancel-receivable';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let [company, warehouse, site] = [] as unknown as [Awaited<ReturnType<typeof createCompany>>, string, string];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  const placeOf = async (project: string) => (await run(sql`select id from inventory_locations where project_id = ${project}`))[0]!.id as string;
  site = await placeOf(company.project);
  warehouse = await add('inventory_locations', { name: 'Bodega central', kind: 'warehouse' });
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
const change = async ({ id }: Piece, body: Record<string, unknown>, route = EVENT) => read(await route(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), version: (await get(id)).body.version, ...body }) }), context(id)));
const terms = { renter_name: 'Obras del Norte', rate_period: 'week', rate_cents: 500_00, starts_on: '2026-01-10', expected_return_on: '2026-01-24', due_date: '2026-01-25', total_cents: 1_160_00, has_invoice: true };
const rent = (piece: Piece, more = {}) => change(piece, { ...terms, ...more }, RENT);
const comeback = (piece: Piece, more = {}) => change(piece, { to_location_id: warehouse, returned_on: '2026-01-26', ...more }, RETURN);
const accounts = () => run(sql`select id, debtor_name, project_id, source_type, description, due_date::text as due_date, subtotal_cents::int as subtotal_cents, tax_cents::int as tax_cents, total_cents::int as total_cents, status, version from receivables`);
const names = async (query: string) => (await (await LIST(new Request(`https://app.test/${query}`))).json()).data.map(({ name }: { name: string }) => name);

test('a rental takes the piece out of its place and creates its account to collect', async () => {
  const piece = (await create({ location_id: site })).body;
  const { status, body } = await rent(piece);
  expect(status).toBe(201);
  expect(body).toMatchObject({ status: 'rented', location: null, rental: { renter_name: 'Obras del Norte', rate_period: 'week', rate_cents: 500_00, starts_on: '2026-01-10', expected_return_on: '2026-01-24', is_late: true, total_cents: 1_160_00, pending_cents: 1_160_00 } });
  expect(await accounts()).toMatchObject([{ id: body.rental.receivable_id, debtor_name: 'Obras del Norte', project_id: null, source_type: 'asset_rental', description: 'Renta de Revolvedora 1 saco (HER-0001)', due_date: '2026-01-25', subtotal_cents: 1_000_00, tax_cents: 160_00, total_cents: 1_160_00, status: 'open' }]);
  expect((await rent(piece)).body.error.message).toBe('Esta herramienta está rentada. Registra primero su devolución.');
  expect((await change(piece, { type: 'transfer', to_location_id: site })).body.error.code).toBe('INVALID_TRANSITION');
  expect((await change(piece, { type: 'repair', notes: 'No enciende' })).body.error.message).toBe('Esta herramienta está rentada. Registra primero su devolución.');
  expect(await accounts()).toHaveLength(1);
});

test('the open rentals are listed, and the late ones apart', async () => {
  await rent((await create()).body);
  await rent((await create({ name: 'Rotomartillo' })).body, { expected_return_on: '2099-01-01' });
  await create({ name: 'Vibrador' });
  expect([await names('?status=rented'), await names('?late=true')]).toEqual([['Revolvedora 1 saco', 'Rotomartillo'], ['Revolvedora 1 saco']]);
});

test('it comes back where it is said, ready or to be repaired, and can be rented again', async () => {
  const piece = (await create()).body;
  expect((await comeback(piece)).body.error.message).toBe('Esta herramienta no está rentada.');
  await rent(piece);
  expect((await comeback(piece, { returned_on: '2026-01-09' })).body.error.fields).toEqual({ returned_on: 'No pudo regresar antes de salir.' });
  expect((await comeback(piece, { needs_repair: true, notes: 'Banda rota' })).body).toMatchObject({ status: 'in_repair', location: 'Bodega central', rental: null });
  await change(piece, { type: 'repaired', to_location_id: site });
  await rent(piece, { starts_on: '2026-02-01', expected_return_on: '2026-02-02', has_invoice: false });
  expect((await comeback(piece, { returned_on: '2026-02-02' })).body).toMatchObject({ status: 'available', rental: null });
  expect(await run(sql`select returned_on::text as day from asset_rentals order by returned_on`)).toEqual([{ day: '2026-01-26' }, { day: '2026-02-02' }]);
  expect((await accounts()).map(({ status, tax_cents }) => [status, tax_cents]).sort()).toEqual([['open', 0], ['open', 160_00]]);
});

test('sent twice, or by two people at once, there is one rental and one account', async () => {
  const piece = (await create()).body;
  const id = randomUUID();
  expect((await Promise.all([rent(piece, { id, version: piece.version }), rent(piece, { id, version: piece.version })])).map(({ status }) => status).sort()).toEqual([200, 201]);
  expect((await rent(piece, { id, total_cents: 1 })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect((await rent(piece, { id, has_invoice: false })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  const back = randomUUID();
  expect([(await comeback(piece, { id: back })).status, (await comeback(piece, { id: back })).status]).toEqual([201, 200]);
  expect((await comeback(piece, { id: back, returned_on: '2026-01-25' })).body.error).toMatchObject({ code: 'IDEMPOTENCY_CONFLICT', message: 'Esa devolución ya se guardó con otra fecha.' });
  const { version } = (await get(piece.id)).body;
  const again = { version, starts_on: '2026-01-26', expected_return_on: '2026-01-30' };
  expect((await Promise.all([rent(piece, again), rent(piece, again)])).map(({ status }) => status).sort()).toEqual([201, 409]);
  expect(await accounts()).toHaveLength(2);
});

test('a rental needs who, how much and dates that make sense, and only who runs the inventory does it', async () => {
  const piece = (await create()).body;
  expect((await rent(piece, { renter_name: ' ', rate_cents: 0 })).body.error.fields).toEqual({ renter_name: 'Escribe a quién se la rentas.', rate_cents: 'Escribe un monto mayor a cero.' });
  expect((await rent(piece, { expected_return_on: '2026-01-09' })).body.error.fields).toEqual({ expected_return_on: 'No puede regresar antes de salir.' });
  expect((await rent(piece, { starts_on: '2099-01-01', expected_return_on: '2099-01-02' })).body.error.fields).toEqual({ starts_on: 'Regístrala el día en que sale.' });
  await rent(piece);
  await as('resident');
  const { rental } = (await get(piece.id)).body;
  expect(Object.keys(rental).sort()).toEqual(['expected_return_on', 'id', 'is_late', 'renter_name', 'starts_on']);
  expect([(await rent(piece)).status, (await comeback(piece)).status]).toEqual([403, 403]);
});

test('the account of a rental can be cancelled while nobody paid it', async () => {
  const piece = (await create()).body;
  await rent(piece, { has_invoice: false });
  expect((await get(piece.id)).body.rental).toMatchObject({ is_cancelled: false });
  const [account] = await accounts() as { id: string; version: number }[];
  await cancelReceivable(await getAuthContext(await signIn(company, 'admin')), account!.id, { version: account!.version, reason: 'Regresó el mismo día' }, db);
  expect((await get(piece.id)).body.rental).toMatchObject({ pending_cents: 0, is_cancelled: true });
  // It can still charge a late return, without VAT like its rental.
  expect((await comeback(piece, { extra_cents: 580_00 })).status).toBe(201);
  expect((await accounts()).map(({ total_cents, tax_cents, status }) => [total_cents, tax_cents, status])).toEqual(expect.arrayContaining([[580_00, 0, 'open'], [1_160_00, 0, 'cancelled']]));
});

test('a late return can charge its extra time once, in another account like the one of its rental', async () => {
  const piece = (await create()).body;
  await rent(piece);
  const id = randomUUID();
  const { version } = (await get(piece.id)).body;
  const late = { id, version, extra_cents: 580_00 };
  expect((await Promise.all([comeback(piece, late), comeback(piece, late)])).map(({ status }) => status).sort()).toEqual([200, 201]);
  const saved = (await accounts()).find(({ total_cents }) => total_cents === 580_00);
  expect(saved).toMatchObject({ debtor_name: 'Obras del Norte', project_id: null, source_type: 'asset_rental', description: 'Cobro extra por regreso tardío de Revolvedora 1 saco (HER-0001)', due_date: '2026-01-26', subtotal_cents: 500_00, tax_cents: 80_00, status: 'open' });
  expect(await accounts()).toHaveLength(2);
  expect(await run(sql`select source_id from receivables where total_cents = 58000`)).toEqual([{ source_id: id }]);
  expect(await run(sql`select summary from audit_log where action = 'income.create' and entity_id = ${saved!.id as string}`)).toEqual([{ summary: 'Creó la cuenta por cobrar: Cobro extra por regreso tardío de Revolvedora 1 saco (HER-0001).' }]);
  for (const other of [{ ...late, extra_cents: 1_00 }, { id, version }]) expect((await comeback(piece, other)).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  // The next rental shows its own account, and the extra one is cancelled apart.
  expect((await rent(piece, { starts_on: '2026-01-26', expected_return_on: '2026-01-30' })).body.rental).toMatchObject({ total_cents: 1_160_00, pending_cents: 1_160_00 });
  await cancelReceivable(await getAuthContext(await signIn(company, 'admin')), saved!.id as string, { version: saved!.version, reason: 'Se lo perdonamos' }, db);
  expect((await accounts()).map(({ total_cents, status }) => [total_cents, status]).sort()).toEqual([[1_160_00, 'open'], [1_160_00, 'open'], [580_00, 'cancelled']]);
  expect((await comeback(piece, late)).status).toBe(200);
});

test('only a late return has an extra charge, and without it nothing is created', async () => {
  const piece = (await create()).body;
  await rent(piece, { has_invoice: false });
  expect((await comeback(piece, { returned_on: '2026-01-24', extra_cents: 500_00 })).body.error.fields).toEqual({ extra_cents: 'Regresó a tiempo: no lleva cobro extra.' });
  expect((await comeback(piece, { extra_cents: 0 })).body.error.fields).toEqual({ extra_cents: 'Escribe un monto mayor a cero.' });
  expect([(await get(piece.id)).body.status, await accounts()]).toEqual(['rented', [expect.anything()]]);
  await as('resident');
  expect((await comeback(piece, { extra_cents: 500_00 })).status).toBe(403);
  await as('manager');
  expect((await comeback(piece)).status).toBe(201);
  expect(await accounts()).toHaveLength(1);
});

test('two people never rent the same piece for the same days', async () => {
  const piece = (await create()).body;
  await rent(piece);
  await comeback(piece);
  const taken = await rent(piece, { starts_on: '2026-01-25', expected_return_on: '2026-01-30' });
  expect(taken.body.error).toMatchObject({ code: 'VALIDATION_FAILED', fields: { starts_on: 'Regresó de otra renta el 26 ene 2026. Elige ese día o uno posterior.' } });
  expect([(await get(piece.id)).body.status, await accounts()]).toEqual(['available', [expect.anything()]]);
  // It can leave again the same day that it came back.
  const id = randomUUID();
  const next = { id, starts_on: '2026-01-26', expected_return_on: '2026-01-30', has_invoice: false };
  expect((await rent(piece, next)).status).toBe(201);
  expect((await rent(piece, { ...next, has_invoice: true })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect((await accounts()).map(({ tax_cents }) => tax_cents).sort()).toEqual([0, 160_00]);
});
