import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as EVENT } from '@/app/api/assets/[id]/events/route';
import { POST as RENT } from '@/app/api/assets/[id]/rentals/route';
import { GET as ONE } from '@/app/api/assets/[id]/route';
import { GET as LIST, POST as CREATE } from '@/app/api/assets/route';
import { getAuthContext } from '@/core/access/application/get-auth-context';
import { requestUpload } from '@/core/files/application/files';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import type { Storage } from '@/lib/server/storage';
import { findFileRecords } from '@/db/files';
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
const accounts = () => run(sql`select id, debtor_name, project_id, source_type, description, due_date::text as due_date, subtotal_cents::int as subtotal_cents, tax_cents::int as tax_cents, total_cents::int as total_cents, status, version from receivables`);
const names = async (query: string) => (await (await LIST(new Request(`https://app.test/${query}`))).json()).data.map(({ name }: { name: string }) => name);

const retire = (piece: Piece, more = {}) => change(piece, { type: 'retire', retire_reason: 'breakage', notes: 'Se rompió el mango', ...more });

test('a piece is retired with its reason, leaves the list and keeps its history', async () => {
  const piece = (await create({ location_id: site })).body;
  const gone = await add('employees', { name: 'Ana Ruiz', category: 'Oficial', daily_wage_cents: 400_00, status: 'terminated', terminated_on: '2026-01-10' });
  expect((await retire(piece, { retire_reason: undefined })).body.error.fields).toEqual({ retire_reason: 'Elige el motivo.' });
  expect((await retire(piece, { retire_reason: 'other', notes: ' ' })).body.error.fields).toEqual({ notes: 'Describe el motivo.' });
  const id = randomUUID();
  const { status, body } = await retire(piece, { id, responsible_employee_id: gone });
  expect(status).toBe(201);
  expect(body).toMatchObject({ status: 'retired', location: null, responsible: null });
  expect(body.history.map(({ type, from, retire_reason, notes, responsible }: Record<string, string>) => [type, from, retire_reason, notes, responsible])).toEqual([['retired', 'Casa de prueba', 'breakage', 'Se rompió el mango', 'Ana Ruiz'], ['created', null, null, null, null]]);
  expect([await names(''), await names('?status=retired')]).toEqual([[], ['Revolvedora 1 saco']]);
  expect(await run(sql`select project_id, summary from audit_log where summary like 'Dio de baja%'`)).toEqual([{ project_id: company.project, summary: 'Dio de baja HER-0001 Revolvedora 1 saco por rotura.' }]);
  expect((await retire(piece, { id, responsible_employee_id: gone })).status).toBe(200);
  expect((await retire(piece, { id, responsible_employee_id: gone, retire_reason: 'theft' })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  for (const next of [{ type: 'transfer', to_location_id: site }, { type: 'repair', notes: 'Otra vez' }, { type: 'retire', retire_reason: 'theft' }]) expect((await change(piece, next)).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: 'Esta herramienta ya se dio de baja.' });
  expect((await rent(piece)).body.error.code).toBe('INVALID_TRANSITION');
});

test('one that was rented and will not come back ends its rental, and its account stays', async () => {
  const piece = (await create()).body;
  await rent(piece);
  expect((await retire(piece, { retire_reason: 'theft' })).body).toMatchObject({ status: 'retired', rental: null });
  expect(await names('?late=true')).toEqual([]);
  expect(await run(sql`select returned_on = (now() at time zone 'America/Mexico_City')::date as today from asset_rentals`)).toEqual([{ today: true }]);
  expect((await accounts()).map(({ status }) => status)).toEqual(['open']);
  expect(await run(sql`select count(*)::int as expenses from transactions`)).toEqual([{ expenses: 0 }]);
});

test('one on its way arrives first, and only who runs the inventory retires', async () => {
  const piece = (await create()).body;
  await change(piece, { type: 'transfer', to_location_id: site, in_transit: true });
  expect((await retire(piece)).body.error.message).toBe('Esta herramienta va en camino. Registra primero su llegada.');
  await as('resident');
  expect((await retire(piece)).status).toBe(403);
});

test('its photo is seen by whoever sees the piece', async () => {
  const [mine, other] = [(await create({ location_id: site })).body, (await create()).body];
  const storage = { uploadLink: async () => 'https://storage.test/upload' } as unknown as Storage;
  const photo = { id: randomUUID(), name: 'revolvedora.jpg', type: 'image/jpeg', size: 10, sha256: 'a'.repeat(64) };
  const upload = async (role: Role, more: object) => requestUpload({ db, storage }, await getAuthContext(await signIn(company, role, [company.project])), { ...photo, ...more });
  const admin = await getAuthContext(await signIn(company, 'admin'));
  await requestUpload({ db, storage }, admin, { ...photo, asset_id: mine.id });
  expect((await get(mine.id)).body.photos).toMatchObject([{ id: photo.id, status: 'pending' }]);
  await expect(requestUpload({ db, storage }, admin, { ...photo, asset_id: other.id })).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  await expect(upload('resident', { id: randomUUID(), asset_id: mine.id })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect((await company.run((tx) => findFileRecords(tx, photo.id))).records).toMatchObject([{ action: 'inventory.read', projectId: company.project }]);
  await retire(mine);
  expect((await company.run((tx) => findFileRecords(tx, photo.id))).records).toMatchObject([{ action: 'inventory.read', projectId: null }]);
});
