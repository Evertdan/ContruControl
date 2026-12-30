import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET, PATCH } from '@/app/api/quotes/[id]/route';
import { POST } from '@/app/api/quotes/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let client: string;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  client = randomUUID();
  await run(sql`insert into clients (id, organization_id, created_by, name, contact_name, phone) values (${client}, ${company.id}, 'user', 'Familia García', 'Ana', '+527712345678')`);
  await as('admin');
});
afterAll(() => db.$client.end());

const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query));
const as = async (role: Role, where = company) => {
  const identity = await signIn(where, role);
  vi.mocked(currentIdentity).mockResolvedValue(identity);
  return identity;
};
const request = (method: string, body?: unknown) => new Request('https://app.test/', { method, body: body === undefined ? undefined : JSON.stringify(body) });
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const line = (changes = {}) => ({ id: randomUUID(), concept_id: null, name: 'Obra completa', category: null, unit: 'lote', quantity: '1', quantity_is_manual: true, unit_cost_cents: 42_500_000, ...changes });
const data = () => ({
  client_id: client, project_name: 'Casa residencial García', location: 'Pachuca, Hidalgo', surface_m2: '120', levels: 2, payment_terms: '50% anticipo, 50% al finalizar',
  advance_rate: '0.5', markup_rate: '0.25', notes: 'No incluye permisos.', items: [line()],
});
const create = async (body: object) => { const answer = await POST(request('POST', body)); return { status: answer.status, body: await answer.json() }; };
const edit = async (id: string, body: object) => { const answer = await PATCH(request('PATCH', body), on(id)); return { status: answer.status, body: await answer.json() }; };

test('the server calculates profit, margin, VAT and total', async () => {
  const id = randomUUID();
  const body = { id, ...data() };
  const first = await create(body);
  expect(first).toMatchObject({ status: 201, body: {
    status: 'draft', folio: null, version: 1, location: 'Pachuca, Hidalgo', validity_days: 30, advance_rate: '0.5', payment_terms: '50% anticipo, 50% al finalizar', notes: 'No incluye permisos.',
    cost_cents: 42_500_000, profit_cents: 10_625_000, margin_bp: 2000, subtotal_cents: 53_125_000, tax_cents: 8_500_000, total_cents: 61_625_000, rounding_cents: 0,
    items: [{ unit_price_cents: 53_125_000, total_cents: 53_125_000 }],
  } });
  expect(await (await GET(request('GET'), on(id))).json()).toEqual({ ...first.body, can_update: true, tracking: { created_at: expect.any(String), author: null, sent_at: null, first_viewed_at: null, decided_at: null, decision_source: null, decision_reason: null, has_project: false, has_link: false } });
  // The company changes its VAT: a retry of the same request is still the same quote.
  await db.execute(sql`update organizations set tax_rate = 0.08, quote_validity_days = 15 where id = ${company.id}`);
  expect(await create(body)).toEqual({ status: 200, body: first.body });
  expect((await create({ ...body, project_name: 'Otra' })).status).toBe(409);
  expect((await create({ ...data(), id: randomUUID() })).body).toMatchObject({ tax_rate: '0.08', validity_days: 15 });
  expect((await create({ ...body, id: randomUUID(), total_cents: 1 })).status).toBe(422);
});

test('the example of the contract is a valid quote', async () => {
  const answer = await create({ id: randomUUID(), client_id: client, project_name: 'Casa residencial García', surface_m2: '120', levels: 2, validity_days: 30, advance_rate: '0.5', markup_rate: '0.25', items: [{ id: randomUUID(), name: 'Zanja', unit: 'm', quantity: '25', unit_cost_cents: 280_000 }] });
  expect(answer).toMatchObject({ status: 201, body: { location: null, payment_terms: null, notes: null, items: [{ concept_id: null, category: null, quantity_is_manual: false, unit_price_cents: 350_000, total_cents: 8_750_000 }] } });
});

test('editing replaces the lines, calculates again and keeps history', async () => {
  const id = randomUUID();
  await create({ id, ...data() });
  const changes = { ...data(), validity_days: 15, items: [line({ name: 'Cimentación', unit: 'm³', quantity: '25', unit_cost_cents: 280_000 }), line({ quantity: '1.5', unit_cost_cents: 333 })] };
  const edited = await edit(id, { version: 1, ...changes });
  expect(edited).toMatchObject({ status: 200, body: { version: 2, location: 'Pachuca, Hidalgo', items: [{ name: 'Cimentación', unit_price_cents: 350_000, total_cents: 8_750_000 }, { unit_price_cents: 416, total_cents: 624 }], subtotal_cents: 8_750_624 } });
  expect((await edit(id, { version: 2, ...changes })).body.version).toBe(2);
  // The same edit again, because its answer was lost, is not a change of somebody else.
  expect(await edit(id, { version: 1, ...changes })).toMatchObject({ status: 200, body: { version: 2 } });
  expect(await edit(id, { version: 1, ...changes, project_name: 'Otra' })).toMatchObject({ status: 409, body: { error: { code: 'VERSION_CONFLICT', current: { version: 2, items: [{ name: 'Cimentación' }, {}] } } } });
  expect((await edit(id, { version: 2, ...changes, items: [] })).body).toMatchObject({ version: 3, total_cents: 0, margin_bp: null, items: [] });
  expect((await run(sql`select summary from audit_log order by created_at`)).rows.map(({ summary }) => summary)).toEqual(['Creó la cotización Casa residencial García.', 'Editó la cotización Casa residencial García.', 'Editó la cotización Casa residencial García.']);
});

test('a price fixed from the simulator stays until the price changes', async () => {
  const id = randomUUID();
  const body = data();
  await create({ id, ...body });
  await run(sql`update quotes set target_subtotal_cents = 53125100, subtotal_cents = 53125100, rounding_cents = 100, tax_cents = 8500016, total_cents = 61625116 where id = ${id}`);
  expect((await edit(id, { version: 2, ...body, validity_days: 30, notes: 'Otra nota' })).body).toMatchObject({ version: 3, target_subtotal_cents: 53_125_100, rounding_cents: 100, total_cents: 61_625_116 });
  expect((await edit(id, { version: 3, ...body, validity_days: 30, markup_rate: '0.3' })).body).toMatchObject({ target_subtotal_cents: null, rounding_cents: 0, subtotal_cents: 55_250_000 });
});

test('editing a shared draft revokes its link; a sent quote cannot be edited', async () => {
  const id = randomUUID();
  const body = { validity_days: 30, ...data() };
  await create({ id, ...body });
  await run(sql`insert into quote_share_links (id, organization_id, created_by, quote_id, token_hash, expires_at) values (${randomUUID()}, ${company.id}, 'user', ${id}, ${randomUUID()}, now() + interval '30 days')`);
  const revoked = async () => (await run(sql`select revoked_at is not null as revoked from quote_share_links where quote_id = ${id}`)).rows[0]!.revoked;
  expect((await edit(id, { version: 1, ...body })).status).toBe(200);
  expect(await revoked()).toBe(false);
  await edit(id, { version: 1, ...body, notes: null });
  expect(await revoked()).toBe(true);
  await run(sql`update quotes set status = 'sent', folio = 'COT-2026-0001' where id = ${id}`);
  expect(await edit(id, { version: 3, ...body })).toMatchObject({ status: 409, body: { error: { code: 'INVALID_TRANSITION' } } });
});

test('wrong data is refused with its field', async () => {
  const taken = line();
  await create({ id: randomUUID(), ...data(), items: [taken] });
  expect((await create({ id: randomUUID(), ...data(), items: [taken] })).status).toBe(409);
  expect((await create({ id: randomUUID(), ...data(), notes: 'a\ud800' })).body.error.code).toBe('INVALID_JSON');
  const repeated = line();
  for (const [changes, field] of [
    [{ client_id: randomUUID() }, 'client_id'], [{ advance_rate: '1.01' }, 'advance_rate'], [{ markup_rate: '-0.1' }, 'markup_rate'], [{ validity_days: 0 }, 'validity_days'],
    [{ items: [line({ quantity: '0' })] }, 'items.0.quantity'], [{ items: [line({ concept_id: randomUUID() })] }, 'items.0.concept_id'], [{ items: [repeated, repeated] }, 'items'],
  ] as const) {
    const { status, body } = await create({ id: randomUUID(), ...data(), ...changes });
    expect([status, Object.keys(body.error.fields)]).toEqual([422, [field]]);
  }
  for (const [markup_rate, quantity, unit_cost_cents] of [['0.25', '99999999', 9_000_000_000_000], ['900', '0.0001', 9_000_000_000_000_000]] as const) {
    expect((await create({ id: randomUUID(), ...data(), markup_rate, items: [line({ quantity, unit_cost_cents })] })).status).toBe(422);
  }
});

test('a manager sees every quote and edits only their own', async () => {
  const id = randomUUID();
  const body = { validity_days: 30, ...data() };
  await create({ id, ...body });
  await as('manager');
  expect([(await GET(request('GET'), on(id))).status, (await edit(id, { version: 1, ...body })).status]).toEqual([200, 403]);
  const own = randomUUID();
  const mine = { ...body, items: [line()] };
  await create({ id: own, ...mine });
  expect((await edit(own, { version: 1, ...mine, notes: null })).status).toBe(200);
  await as('accountant');
  expect([(await GET(request('GET'), on(id))).status, (await create({ id: randomUUID(), ...data() })).status, (await edit(id, { version: 1, ...body })).status]).toEqual([200, 403, 403]);
  await as('resident');
  expect((await GET(request('GET'), on(id))).status).toBe(403);
  await as('admin', await createCompany(db));
  expect([(await GET(request('GET'), on(id))).status, (await edit(id, { version: 1, ...body, client_id: null })).status]).toEqual([404, 404]);
});
