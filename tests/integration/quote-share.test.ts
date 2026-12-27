import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as revoke } from '@/app/api/quotes/[id]/revoke-link/route';
import { PATCH } from '@/app/api/quotes/[id]/route';
import { POST as share } from '@/app/api/quotes/[id]/share/route';
import { POST } from '@/app/api/quotes/route';
import { readShareToken } from '@/lib/server/share-token';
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
const as = async (role: Role, where = company) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(where, role));
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const request = (method: string, body?: unknown) => new Request('https://app.test/', { method, body: body === undefined ? undefined : JSON.stringify(body) });
const data = (changes = {}) => ({
  client_id: client, project_name: 'Casa', surface_m2: null, levels: null, validity_days: 30, payment_terms: null, advance_rate: '0', markup_rate: '0.25', notes: null,
  items: [{ id: randomUUID(), concept_id: null, name: 'Obra', category: null, unit: 'lote', quantity: '1', quantity_is_manual: true, unit_cost_cents: 100 }], ...changes,
});
async function create(changes = {}) {
  const id = randomUUID();
  expect((await POST(request('POST', { id, ...data(changes) }))).status).toBe(201);
  return id;
}
const act = async (action: typeof share, id: string) => { const answer = await action(request('POST'), on(id)); return { status: answer.status, body: await answer.json() }; };
const links = async (id: string) => (await run(sql`
  select token_hash, revoked_at is not null as revoked, (expires_at at time zone 'America/Mexico_City')::text as until, ((now() at time zone 'America/Mexico_City')::date + 31)::timestamp::text as expected
  from quote_share_links where quote_id = ${id} order by created_at`)).rows;

test('sharing gives a folio once, a last day and a link that only the hash knows', async () => {
  const id = await create();
  const first = await act(share, id);
  expect(first).toMatchObject({ status: 200, body: { quote: { id, status: 'draft', folio: expect.stringMatching(/^COT-\d{4}-0001$/), version: 2 } } });
  const { organizationId, hash } = readShareToken(first.body.token)!;
  expect(organizationId).toBe(company.id);
  const [link] = await links(id);
  expect(link).toMatchObject({ token_hash: hash, revoked: false, until: link!.expected });
  const again = await act(share, id);
  expect(again.body.quote).toEqual(first.body.quote);
  expect(again.body.token).not.toBe(first.body.token);
  expect((await act(share, await create())).body.quote.folio).toMatch(/-0002$/);
  const { rows } = await run(sql`select summary, changes::text as changes from audit_log where entity_id = ${id} order by created_at`);
  expect(rows.map(({ summary }) => summary)).toEqual(['Creó la cotización Casa.', ...Array(2).fill(`Compartió la cotización ${first.body.quote.folio}.`)]);
  expect(JSON.stringify(rows)).not.toContain(first.body.token.split('.')[1]);
});

test('editing or revoking stops every link and keeps the folio', async () => {
  const id = await create();
  const { quote } = (await act(share, id)).body;
  await act(share, id);
  const edited = await PATCH(request('PATCH', { version: quote.version, ...data({ validity_days: 10 }) }), on(id));
  expect(await edited.json()).toMatchObject({ folio: quote.folio });
  expect((await links(id)).map(({ revoked }) => revoked)).toEqual([true, true]);
  const shorter = (await act(share, id)).body.quote.expires_on;
  expect(Date.parse(quote.expires_on) - Date.parse(shorter)).toBe(20 * 86_400_000);
  expect((await links(id)).at(-1)!.until).toBe(`${new Date(Date.parse(shorter) + 86_400_000).toISOString().slice(0, 10)} 00:00:00`);
  expect((await act(revoke, id)).status).toBe(200);
  expect((await act(revoke, id)).status).toBe(200);
  expect((await links(id)).every(({ revoked }) => revoked)).toBe(true);
  expect((await run(sql`select 1 from audit_log where summary like 'Revocó%'`)).rows).toHaveLength(1);
});

test('only a complete and open quote can be shared', async () => {
  expect((await act(share, await create({ client_id: null, items: [] }))).body.error).toMatchObject({ code: 'VALIDATION_FAILED', fields: { client_id: 'Elige un cliente.', items: 'Agrega al menos un concepto.' } });
  const id = await create();
  await act(share, id);
  await run(sql`update quotes set status = 'sent', expires_on = expires_on - 5 where id = ${id}`);
  const kept = (await run(sql`select expires_on::text as day from quotes where id = ${id}`)).rows[0]!.day;
  expect((await act(share, id)).body.quote.expires_on).toBe(kept);
  const today = sql`(now() at time zone 'America/Mexico_City')::date`;
  for (const [status, day, expected] of [['sent', sql`${today}`, 200], ['sent', sql`${today} - 1`, 409], ['accepted', sql`${today}`, 409], ['cancelled', sql`${today}`, 409]] as const) {
    await run(sql`update quotes set status = ${status}, expires_on = ${day} where id = ${id}`);
    expect([status, (await act(share, id)).status]).toEqual([status, expected]);
  }
});

test('people share and revoke only what they may change', async () => {
  const id = await create();
  for (const role of ['manager', 'accountant', 'resident'] as const) {
    await as(role);
    expect([role, (await act(share, id)).status, (await act(revoke, id)).status]).toEqual([role, 403, 403]);
  }
  await as('manager');
  expect((await act(share, await create())).status).toBe(200);
  await as('admin', await createCompany(db));
  expect([(await act(share, id)).status, (await act(revoke, id)).status]).toEqual([404, 404]);
});
