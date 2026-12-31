import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as answer } from '@/app/api/public/quotes/[token]/decide/route';
import { GET as view } from '@/app/api/public/quotes/[token]/route';
import { POST as cancelRoute } from '@/app/api/quotes/[id]/cancel/route';
import { POST as decide } from '@/app/api/quotes/[id]/decide/route';
import { POST as revoke } from '@/app/api/quotes/[id]/revoke-link/route';
import { GET, PATCH } from '@/app/api/quotes/[id]/route';
import { POST as send } from '@/app/api/quotes/[id]/send/route';
import { POST as share } from '@/app/api/quotes/[id]/share/route';
import { POST } from '@/app/api/quotes/route';
import { newShareToken, readShareToken } from '@/lib/server/share-token';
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
  client_id: client, project_name: 'Casa', location: null, surface_m2: null, levels: null, validity_days: 30, payment_terms: null, advance_rate: '0', markup_rate: '0.25', notes: null,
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
  const hasLink = async () => (await (await GET(request('GET'), on(id))).json()).tracking.has_link;
  expect(await hasLink()).toBe(true);
  expect((await links(id)).at(-1)!.until).toBe(`${new Date(Date.parse(shorter) + 86_400_000).toISOString().slice(0, 10)} 00:00:00`);
  expect((await act(revoke, id)).status).toBe(200);
  expect((await act(revoke, id)).status).toBe(200);
  expect(await hasLink()).toBe(false);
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

const open = async (token: string, address = randomUUID()) => {
  const answer = await view(new Request('https://app.test/', { headers: { 'x-forwarded-for': address } }), { params: Promise.resolve({ token }) });
  return { status: answer.status, body: await answer.json() };
};

test('the client sees exactly the fields of the contract, never a cost', async () => {
  await db.execute(sql`update organizations set phone = '7715550100' where id = ${company.id}`);
  const id = await create({ payment_terms: 'Quincenal', notes: 'Sin permisos', advance_rate: '0.5' });
  const { token, quote } = (await act(share, id)).body;
  const day = (await run(sql`select (now() at time zone 'America/Mexico_City')::date::text as today`)).rows[0]!.today;
  expect(await open(token)).toEqual({ status: 200, body: {
    folio: quote.folio, company: { name: 'Constructora ficticia', phone: '7715550100', logo_url: null }, client_name: 'Familia García', project_name: 'Casa',
    issued_on: day, expires_on: quote.expires_on, status: 'sent', items: [{ name: 'Obra', unit: 'lote', quantity: '1', unit_price_cents: 125, total_cents: 125 }],
    rounding_cents: 0, subtotal_cents: 125, tax_kind: 'general', tax_rate: '0.16', tax_cents: 20, total_cents: 145, advance_rate: '0.5', payment_terms: 'Quincenal', notes: 'Sin permisos',
  } });
  const seen = async () => (await run(sql`select first_viewed_at::text as at from quote_share_links where quote_id = ${id}`)).rows[0]!.at;
  const first = await seen();
  expect(first).not.toBeNull();
  await open(token);
  expect(await seen()).toBe(first);
});

test('the client sees that a quote is exempt, but not the share of materials nor their VAT', async () => {
  const id = await create({ tax_kind: 'exempt', material_share: '0.6', items: [{ ...data().items[0]!, unit_cost_cents: 42_500_000 }] });
  const { body } = await open((await act(share, id)).body.token);
  expect(body).toMatchObject({ tax_kind: 'exempt', tax_rate: '0', tax_cents: 0, subtotal_cents: 58_225_000, total_cents: 58_225_000, items: [{ unit_price_cents: 58_225_000 }] });
  expect(JSON.stringify(body)).not.toMatch(/material|cost|profit|margin|markup|4080000|46580000|42500000/);
});

test('a link that is wrong, old, revoked or cancelled answers the same', async () => {
  const id = await create();
  const { token } = (await act(share, id)).body;
  const refusal = await open('x');
  expect(refusal).toMatchObject({ status: 404, body: { error: { code: 'NOT_FOUND' } } });
  const same = async (link: string) => { const { status, body } = await open(link); expect([status, body.error.message]).toEqual([404, refusal.body.error.message]); };
  await same(`${token.slice(0, -4)}AAAA`);
  await same(`${newShareToken((await createCompany(db)).id).token.split('.')[0]}.${token.split('.')[1]}`);
  await run(sql`update quotes set status = 'cancelled' where id = ${id}`);
  await same(token);
  await run(sql`update quotes set status = 'accepted' where id = ${id}`);
  expect((await open(token)).body.status).toBe('accepted');
  await run(sql`update quote_share_links set expires_at = now() where quote_id = ${id}`);
  await same(token);
  await run(sql`update quote_share_links set expires_at = now() + interval '1 day', revoked_at = now() where quote_id = ${id}`);
  await same(token);
});

test('an address that tries too many links has to wait', async () => {
  const address = randomUUID();
  const statuses = [];
  for (let i = 0; i < 61; i += 1) statuses.push((await open('x', address)).status);
  expect(statuses.filter((status) => status === 404)).toHaveLength(60);
  expect(statuses.at(-1)).toBe(429);
});

test('confirming freezes a shared quote once', async () => {
  const id = await create();
  expect((await act(send, id)).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: 'Comparte la cotización antes de marcarla como enviada.' });
  const { token, quote } = (await act(share, id)).body;
  await act(revoke, id);
  expect((await act(send, id)).status).toBe(409);
  const { token: live } = (await act(share, id)).body;
  await run(sql`update quote_share_links set expires_at = now() where quote_id = ${id}`);
  expect((await act(send, id)).status).toBe(409);
  await run(sql`update quote_share_links set expires_at = now() + interval '1 day' where quote_id = ${id}`);
  const sent = await act(send, id);
  expect(sent).toMatchObject({ status: 200, body: { id, status: 'sent', folio: quote.folio, expires_on: quote.expires_on, total_cents: 145 } });
  expect(await act(send, id)).toEqual(sent);
  const { rows } = await run(sql`select q.sent_at is not null as dated, (select count(*)::int from audit_log a where a.entity_id = q.id and summary like 'Envió%') as notes from quotes q where id = ${id}`);
  expect(rows).toEqual([{ dated: true, notes: 1 }]);
  const edit = await PATCH(request('PATCH', { version: sent.body.version, ...data() }), on(id));
  expect([edit.status, (await edit.json()).error.code]).toEqual([409, 'INVALID_TRANSITION']);
  expect([(await open(live)).status, (await open(token)).status]).toEqual([200, 404]);
});

test('only an open quote of this person can be confirmed', async () => {
  const id = await create();
  await act(share, id);
  for (const role of ['manager', 'accountant', 'resident'] as const) {
    await as(role);
    expect([role, (await act(send, id)).status]).toEqual([role, 403]);
  }
  await as('admin', await createCompany(db));
  expect((await act(send, id)).status).toBe(404);
  await as('admin');
  for (const [status, expected] of [['accepted', 200], ['rejected', 200], ['expired', 409], ['cancelled', 409]] as const) {
    await run(sql`update quotes set status = ${status} where id = ${id}`);
    const answer = await act(send, id);
    expect([status, answer.status, answer.body.status]).toEqual([status, expected, expected === 200 ? status : undefined]);
  }
});

test('sharing a draft days later gives the older link the same last day, but does not bring back one that ended', async () => {
  const id = await create();
  await act(share, id);
  const old = (await act(share, id)).body.token;
  await run(sql`update quotes set expires_on = expires_on - 10 where id = ${id}`);
  await run(sql`update quote_share_links set expires_at = expires_at - interval '10 days' where quote_id = ${id}`);
  await run(sql`update quote_share_links set expires_at = now() - interval '1 day' where token_hash <> ${readShareToken(old)!.hash} and quote_id = ${id}`);
  const { token, quote } = (await act(share, id)).body;
  const [ended, older, latest] = await links(id);
  expect(older!.until).toBe(older!.expected);
  expect(latest!.until).toBe(older!.until);
  expect(ended!.until).not.toBe(older!.until);
  expect([(await open(old)).body.expires_on, (await open(token)).body.expires_on]).toEqual([quote.expires_on, quote.expires_on]);
});

const mark = async (id: string, body: unknown) => { const reply = await decide(request('POST', body), on(id)); return { status: reply.status, body: await reply.json() }; };
const reply = async (token: string, body: unknown, address = randomUUID()) => {
  const result = await answer(new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body), headers: { 'x-forwarded-for': address } }), { params: Promise.resolve({ token }) });
  return { status: result.status, body: await result.json() };
};
const decided = async (id: string) => (await run(sql`
  select status, decision_source as source, decision_reason as reason, sent_at is not null as sent, decided_at is not null as decided,
    (select json_agg(summary order by created_at) from audit_log where entity_id = q.id and summary ~ 'cliente') as notes from quotes q where id = ${id}`)).rows[0];

test('the client answers a shared draft once, and it is saved as sent and decided', async () => {
  const id = await create();
  const { token, quote } = (await act(share, id)).body;
  expect((await reply(token, { decision: 'maybe' })).status).toBe(422);
  const accepted = await reply(token, { decision: 'accepted' });
  expect(accepted).toMatchObject({ status: 200, body: { folio: quote.folio, status: 'accepted' } });
  expect(JSON.stringify(accepted.body)).not.toMatch(/cost|"id"/);
  expect(await reply(token, { decision: 'accepted' })).toEqual(accepted);
  expect((await reply(token, { decision: 'rejected' })).body.error.code).toBe('INVALID_TRANSITION');
  expect(await decided(id)).toEqual({ status: 'accepted', source: 'client_link', reason: null, sent: true, decided: true, notes: [`El cliente aceptó la cotización ${quote.folio} desde el enlace.`] });
  expect((await run(sql`select n.title, n.type, n.user_id = q.created_by as mine from notifications n join quotes q on q.id = n.entity_id where q.id = ${id}`)).rows).toEqual([{ title: 'Cotización aceptada', type: 'approvals', mine: true }]);
  expect((await act(send, id)).body.status).toBe('accepted');
});

test('the client can say no, and two confirmations at once count as one', async () => {
  const id = await create();
  const { token, quote } = (await act(share, id)).body;
  const [first, second] = await Promise.all([act(send, id), act(send, id)]);
  expect(first).toEqual(second);
  expect((await run(sql`select 1 from audit_log where entity_id = ${id} and summary like 'Envió%'`)).rows).toHaveLength(1);
  expect((await reply(token, { decision: 'rejected' })).body.status).toBe('rejected');
  expect(await decided(id)).toMatchObject({ status: 'rejected', source: 'client_link', notes: [`El cliente rechazó la cotización ${quote.folio} desde el enlace.`] });
});

test('answering or confirming days later keeps the day that the client saw', async () => {
  const issued = async (token: string) => (await open(token)).body.issued_on;
  for (const finish of ['answer', 'confirm'] as const) {
    const id = await create();
    const { token } = (await act(share, id)).body;
    await run(sql`update quote_share_links set created_at = created_at - interval '3 days' where quote_id = ${id}`);
    const day = await issued(token);
    if (finish === 'answer') await reply(token, { decision: 'accepted' });
    else await act(send, id);
    expect([finish, await issued(token)]).toEqual([finish, day]);
  }
});

test('a quote that ended is not answered, even if its link is still open', async () => {
  const id = await create();
  const { token } = (await act(share, id)).body;
  await act(send, id);
  await run(sql`update quotes set expires_on = expires_on - 400 where id = ${id}`);
  expect((await reply(token, { decision: 'accepted' })).status).toBe(404);
  expect(await decided(id)).toMatchObject({ status: 'sent', decided: false });
});

test('a link that stopped working does not accept answers', async () => {
  const id = await create();
  const { token } = (await act(share, id)).body;
  await act(revoke, id);
  const refusals = [await reply(token, { decision: 'accepted' }), await reply('x', { decision: 'accepted' })];
  expect(refusals.map(({ status, body }) => [status, body.error.message])).toEqual(Array(2).fill([404, 'Este enlace ya no funciona. Pide uno nuevo a la empresa que te lo envió.']));
  expect(await decided(id)).toMatchObject({ status: 'draft', decided: false });
  const address = randomUUID();
  const statuses = [];
  for (let i = 0; i < 21; i += 1) statuses.push((await reply('x', { decision: 'accepted' }, address)).status);
  expect(statuses.slice(-2)).toEqual([404, 429]);
});

test('an edit and an answer at the same time never accept what the client did not see', async () => {
  for (let i = 0; i < 5; i += 1) {
    const id = await create();
    const { token, quote } = (await act(share, id)).body;
    const [edited, answered] = await Promise.all([PATCH(request('PATCH', { version: quote.version, ...data({ project_name: 'Otra' }) }), on(id)), reply(token, { decision: 'accepted' })]);
    expect([[200, 404], [409, 200]]).toContainEqual([edited.status, answered.status]);
  }
});

test('a rejection by hand keeps its reason and note', async () => {
  const id = await create();
  await act(share, id);
  expect((await mark(id, { decision: 'accepted' })).body.error.message).toBe('Confirma primero que la enviaste.');
  await act(send, id);
  expect((await mark(id, { decision: 'rejected' })).body.error).toMatchObject({ code: 'VALIDATION_FAILED', fields: { reason: 'Elige un motivo.' } });
  expect((await mark(id, { decision: 'rejected', reason: 'price', note: ' Pidió 10 % menos ' })).body.status).toBe('rejected');
  expect((await mark(id, { decision: 'rejected', reason: 'time' })).status).toBe(200);
  expect((await mark(id, { decision: 'accepted' })).status).toBe(409);
  expect(await decided(id)).toMatchObject({ source: 'manual', reason: 'Precio: Pidió 10 % menos', notes: [expect.stringContaining('Registró que el cliente rechazó')] });
});

test('a quote that ended can only be accepted, and only by hand', async () => {
  for (const status of ['sent', 'expired']) {
    const id = await create();
    await act(share, id);
    await run(sql`update quotes set status = ${status}, expires_on = (now() at time zone 'America/Mexico_City')::date - 1 where id = ${id}`);
    expect((await mark(id, { decision: 'rejected', reason: 'other' })).status).toBe(409);
    expect((await mark(id, { decision: 'accepted' })).body.status).toBe('accepted');
  }
});

test('people decide only what they may change', async () => {
  const id = await create();
  await act(share, id);
  await act(send, id);
  for (const role of ['manager', 'accountant', 'resident'] as const) {
    await as(role);
    expect([role, (await mark(id, { decision: 'accepted' })).status]).toEqual([role, 403]);
  }
  await as('admin', await createCompany(db));
  expect((await mark(id, { decision: 'accepted' })).status).toBe(404);
});

const cancel = async (id: string, body: unknown = { reason: 'Cambió el proyecto' }) => {
  const result = await cancelRoute(request('POST', body), on(id));
  return { status: result.status, body: await result.json() };
};

test('cancelling asks for a reason, stops the link and also works on a draft without folio', async () => {
  const draft = await create({ client_id: null });
  expect((await cancel(draft, { reason: ' ' })).body.error.fields).toEqual({ reason: 'Escribe por qué la cancelas.' });
  expect((await cancel(draft)).body).toMatchObject({ status: 'cancelled', folio: null });
  const id = await create();
  const { token, quote } = (await act(share, id)).body;
  await act(send, id);
  const done = await cancel(id);
  expect(done).toMatchObject({ status: 200, body: { status: 'cancelled', folio: quote.folio } });
  expect(await cancel(id, { reason: 'Otro motivo' })).toEqual(done);
  expect((await open(token)).status).toBe(404);
  expect((await links(id)).every(({ revoked }) => revoked)).toBe(true);
  const { rows } = await run(sql`select summary, changes from audit_log where entity_id = ${id} and summary like 'Canceló%'`);
  expect(rows).toEqual([{ summary: `Canceló la cotización ${quote.folio}.`, changes: { status: { from: 'sent', to: 'cancelled' }, reason: { from: null, to: 'Cambió el proyecto' } } }]);
});

test('an answered or ended quote cannot be cancelled, nor one of another person', async () => {
  const id = await create();
  await act(share, id);
  for (const status of ['accepted', 'rejected', 'expired']) {
    await run(sql`update quotes set status = ${status} where id = ${id}`);
    expect([status, (await cancel(id)).status]).toEqual([status, 409]);
  }
  await run(sql`update quotes set status = 'sent', expires_on = current_date - 3 where id = ${id}`); // the server has not marked it yet
  expect((await cancel(id)).status).toBe(409);
  await run(sql`update quotes set status = 'draft' where id = ${id}`);
  for (const role of ['manager', 'accountant', 'resident'] as const) {
    await as(role);
    expect([role, (await cancel(id)).status]).toEqual([role, 403]);
  }
  await as('admin', await createCompany(db));
  expect((await cancel(id)).status).toBe(404);
});
