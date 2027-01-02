import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as CANCEL } from '@/app/api/estimates/[id]/cancel/route';
import { POST as DECIDE } from '@/app/api/estimates/[id]/decide/route';
import { POST as REOPEN } from '@/app/api/estimates/[id]/reopen/route';
import { GET as READ, PATCH } from '@/app/api/estimates/[id]/route';
import { POST as SEND } from '@/app/api/estimates/[id]/send/route';
import { POST as SIGN } from '@/app/api/estimates/[id]/signatures/route';
import { GET as LIST, POST } from '@/app/api/estimates/route';
import { POST as PAY } from '@/app/api/receivables/[id]/payments/route';
import { cancelCollection, cancelReceivable } from '@/core/finance/application/cancel-receivable';
import { getReceivable } from '@/core/finance/application/receivables';
import { getAuthContext } from '@/core/access/application/get-auth-context';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let [item, user] = ['', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  await run(sql`update projects set contract_cents = 1000000 where id = ${company.project}`);
  item = randomUUID();
  const category = randomUUID();
  await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${category}, ${company.id}, 'user', ${company.project}, 'Obra negra')`);
  await run(sql`insert into budget_items (id, organization_id, created_by, project_id, budget_category_id, name, unit, quantity, unit_cost_cents, unit_price_cents, total_cost_cents, total_price_cents) values (${item}, ${company.id}, 'user', ${company.project}, ${category}, 'Muros', 'm²', 100, 100, 10000, 10000, 1000000)`);
  await as('manager');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project]) => {
  const identity = await signIn(company, role, projects);
  user = identity.userId;
  vi.mocked(currentIdentity).mockResolvedValue(identity);
};
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
type Route = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;
const ask = async (route: Route, id: string, body: object, method = 'POST') => { const answer = await route(new Request('https://app.test/', { method, ...(method !== 'GET' && { body: JSON.stringify(body) }) }), { params: Promise.resolve({ id }) }); return { status: answer.status, body: await answer.json() }; };
const create = async (quantity = '40') => (await ask(POST, '', { id: randomUUID(), project_id: company.project, issue_date: '2026-01-22', due_date: '2026-01-29', items: [{ budget_item_id: item, quantity }] })).body as { id: string; version: number };
const sent = async () => { const { id, version } = await create(); return (await ask(SEND, id, { version })).body as { id: string; version: number; folio: string }; };
async function sign(id: string, party: string) {
  const file = randomUUID();
  await run(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, sha256, status) values (${file}, ${company.id}, ${user}, ${file}, 'firma.png', 'image/png', 10, ${'a'.repeat(64)}, 'ready')`);
  const [{ version }] = (await run(sql`select version from estimates where id = ${id}`)) as [{ version: number }];
  return (await ask(SIGN, id, { version, party, signer_name: 'Juan García', signature_file_id: file })).body as { version: number };
}
const signed = async () => { const { id } = await sent(); await sign(id, 'client'); return { id, version: (await sign(id, 'contractor')).version }; };
const accounts = () => run(sql`select source_id, status, description, due_date::text as due_date, subtotal_cents::float8 as subtotal, tax_cents::float8 as tax, total_cents::float8 as total from receivables where source_type = 'estimate'`);

test('sending gives the folio once, and asking again changes nothing', async () => {
  const { id, version } = await create();
  const both = await Promise.all([ask(SEND, id, { version }), ask(SEND, id, { version })]);
  expect(both.map(({ status, body }) => [status, body.status, body.folio])).toEqual([[200, 'sent', both[0].body.folio], [200, 'sent', both[0].body.folio]]);
  expect(both[0].body.folio).toMatch(/^EST-\d{4}-001$/);
  expect((await sent()).folio).toMatch(/-002$/);
});

test('approving needs both signatures and opens a single account', async () => {
  const { id, version } = await sent();
  expect((await ask(DECIDE, id, { version, decision: 'approved' })).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: expect.stringContaining('Faltan firmas') });
  await sign(id, 'client');
  const last = await sign(id, 'contractor');
  const both = await Promise.all([1, 2].map(() => ask(DECIDE, id, { version: last.version, decision: 'approved' })));
  expect(both.map(({ status, body }) => [status, body.status])).toEqual([[200, 'approved'], [200, 'approved']]);
  expect(both[0]!.body.receivable_id).toMatch(/^[0-9a-f-]{36}$/);
  // When it was sent and approved comes from the activity, as each person sees the estimate.
  const moment = expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:]{8}Z$/);
  expect(last).toMatchObject({ sent_at: moment, approved_at: null });
  expect(both[0]!.body).toMatchObject({ sent_at: moment, approved_at: moment });
  expect(await accounts()).toEqual([{ source_id: id, status: 'open', description: expect.stringMatching(/^Estimación EST-\d{4}-001 de Casa de prueba$/), due_date: '2026-01-29', subtotal: 4_000_00, tax: 640_00, total: 4_640_00 }]);
});

test('the document signed on paper is enough, and an estimate of $0 has nothing to collect', async () => {
  const { id, version } = await create();
  const advance = randomUUID();
  await run(sql`insert into receivables (id, organization_id, created_by, debtor_name, project_id, source_type, description, due_date, subtotal_cents, tax_cents, total_cents) values (${advance}, ${company.id}, 'user', 'Cliente', ${company.project}, 'advance', 'Anticipo', '2026-01-05', 1000000, 160000, 1160000)`);
  expect((await ask(PAY, advance, payment(11_600_00))).status).toBe(201);
  await run(sql`update estimates set amortization_rate = 1, amortization_cents = subtotal_cents, tax_cents = 0, total_cents = 0 where id = ${id}`);
  const { body } = await ask(SEND, id, { version: version + 1 });
  await run(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, sha256) values (${item}, ${company.id}, 'user', ${item}, 'firmada.pdf', 'application/pdf', 10, ${'a'.repeat(64)})`);
  await run(sql`update estimates set signed_pdf_file_id = ${item} where id = ${id}`);
  expect((await ask(DECIDE, id, { version: body.version + 1, decision: 'approved' })).body.status).toBe('paid');
  expect(await accounts()).toEqual([]);
});

test('rejecting says why, and going back to draft asks for new signatures', async () => {
  const { id, version } = await signed();
  expect((await ask(DECIDE, id, { version, decision: 'rejected' })).body.error.fields).toHaveProperty('reason');
  const rejected = await ask(DECIDE, id, { version, decision: 'rejected', reason: 'Falta un muro' });
  expect(rejected.body).toMatchObject({ status: 'rejected', status_reason: 'Falta un muro' });
  const { body } = await ask(REOPEN, id, { version: rejected.body.version });
  expect(body).toMatchObject({ status: 'draft', status_reason: null, signatures: [], folio: rejected.body.folio });
  const edited = await ask(PATCH, id, { version: body.version, issue_date: '2026-01-22', due_date: '2026-01-29', items: [{ budget_item_id: item, quantity: '50' }] }, 'PATCH');
  expect(edited.body).toMatchObject({ subtotal_cents: 5_000_00 });
  const again = await ask(SEND, id, { version: edited.body.version });
  expect(again.body.folio).toBe(rejected.body.folio);
  expect((await ask(DECIDE, id, { version: again.body.version, decision: 'approved' })).body.error.message).toContain('Faltan firmas');
});

test('only the valid steps are possible, on what this person saw', async () => {
  const { id, version } = await create();
  expect((await ask(DECIDE, id, { version, decision: 'approved' })).body.error.code).toBe('INVALID_TRANSITION');
  expect((await ask(SEND, id, { version: 9 })).body.error.code).toBe('VERSION_CONFLICT');
  const done = await signed();
  const { body } = await ask(DECIDE, done.id, { version: done.version, decision: 'approved' });
  for (const [route, more] of [[REOPEN, {}], [SEND, {}], [DECIDE, { decision: 'rejected', reason: 'Ya no' }]] as const) expect((await ask(route, done.id, { version: body.version, ...more })).body.error.code).toBe('INVALID_TRANSITION');
  await run(sql`update projects set status = 'suspended' where id = ${company.project}`);
  expect((await ask(SEND, id, { version })).body.error.code).toBe('INVALID_TRANSITION');
});

test('only who runs the project sends and decides', async () => {
  const { id, version } = await create();
  for (const role of ['resident', 'accountant'] as const) {
    await as(role);
    expect([(await ask(SEND, id, { version })).status, (await ask(DECIDE, id, { version, decision: 'approved' })).status, (await ask(REOPEN, id, { version })).status]).toEqual([403, 403, 403]);
  }
  await as('manager', []);
  expect((await ask(SEND, id, { version })).status).toBe(404);
});

test('going back to draft also drops the document signed on paper', async () => {
  const { id, version } = await sent();
  await run(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, sha256) values (${item}, ${company.id}, 'user', ${item}, 'firmada.pdf', 'application/pdf', 10, ${'a'.repeat(64)})`);
  await run(sql`update estimates set signed_pdf_file_id = ${item} where id = ${id}`);
  const { body } = await ask(REOPEN, id, { version: version + 1 });
  expect(body).toMatchObject({ status: 'draft', signed_pdf_file_id: null });
  const again = await ask(SEND, id, { version: body.version });
  expect((await ask(DECIDE, id, { version: again.body.version, decision: 'approved' })).body.error.message).toContain('Faltan firmas');
});

const approved = async () => { const { id, version } = await signed(); return (await ask(DECIDE, id, { version, decision: 'approved' })).body as { id: string; version: number }; };
const accountOf = async (id: string) => (await run(sql`select id from receivables where source_id = ${id}`))[0]!.id as string;
const payment = (amount_cents: number) => ({ id: randomUUID(), amount_cents, paid_on: '2026-01-30', payment_method: 'transfer' });
const statusOf = async (id: string) => (await run(sql`select status from estimates where id = ${id}`))[0]!.status;

test('cancelling says why, closes the account and gives back the progress', async () => {
  const { id, version } = await approved();
  expect((await ask(CANCEL, id, { version, reason: '' })).body.error.fields).toHaveProperty('reason');
  const both = await Promise.all([1, 2].map(() => ask(CANCEL, id, { version, reason: 'Se midió mal' })));
  expect(both.map(({ body }) => [body.status, body.status_reason])).toEqual([['cancelled', 'Se midió mal'], ['cancelled', 'Se midió mal']]);
  expect(await accounts()).toMatchObject([{ status: 'cancelled' }]);
  expect(await create('100')).toMatchObject({ status: 'draft' });
});

test('collecting everything pays the estimate, and one with payments is not cancelled', async () => {
  const { id, version } = await approved();
  const account = await accountOf(id);
  await ask(PAY, account, payment(4_000_00));
  expect(await statusOf(id)).toBe('approved');
  expect((await ask(CANCEL, id, { version, reason: 'Se midió mal' })).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: expect.stringContaining('cobros') });
  await ask(PAY, account, payment(640_00));
  expect(await statusOf(id)).toBe('paid');
});

test('collecting and cancelling at the same time never leaves money in a cancelled estimate', async () => {
  // The whole balance also changes the estimate, so both write in the same two rows.
  for (const cents of [1_00, 4_640_00]) {
    await run(sql`update estimates set status = 'cancelled' where status <> 'cancelled'`);
    const { id, version } = await approved();
    const [paid, cancelled] = await Promise.all([ask(PAY, await accountOf(id), payment(cents)), ask(CANCEL, id, { version, reason: 'Se midió mal' })]);
    expect([[201, 409], [409, 200]]).toContainEqual([paid.status, cancelled.status]);
  }
});

test('the list is filtered by state, project and text, and a resident sees it without totals', async () => {
  const list = async (query = '') => (await LIST(new Request(`https://app.test/${query}`))).json();
  await create('10');
  const { id } = await approved();
  const all = await list();
  expect(all.data.map(({ status, is_overdue, total_cents }: Record<string, unknown>) => [status, is_overdue, total_cents])).toEqual([['approved', true, 4_640_00], ['draft', false, 1_160_00]]);
  expect(all.counts).toEqual({ draft: 1, sent: 0, approved: 1, rejected: 0, paid: 0, cancelled: 0 });
  for (const query of ['?status=approved', '?q=est-', `?project_id=${company.project}&status=approved`]) expect((await list(query)).data.map((one: { id: string }) => one.id)).toEqual([id]);
  const first = await list('?limit=1');
  expect((await list(`?limit=1&cursor=${first.next_cursor}`)).data).toMatchObject([{ status: 'draft' }]);
  expect((await list(`?project_id=${randomUUID()}`)).data).toEqual([]);
  await as('resident');
  expect(JSON.stringify(await list())).not.toContain('cents');
  await as('resident', []);
  expect(await list()).toMatchObject({ data: [], counts: { draft: 0, approved: 0 } });
});

// Their days are never the same: 25 hours apart.
const zones = ['Pacific/Pago_Pago', 'Pacific/Kiritimati'] as const;
const moveTo = (zone: string) => run(sql`update organizations set timezone = ${zone} where id = ${company.id}`);

test('the detail says that one is late like the list, by the day of the company', async () => {
  const [early, ahead] = zones;
  const due = async (days: number, status = 'approved') => {
    const { id } = await create('1');
    await run(sql`update estimates set status = ${status}, due_date = (now() at time zone ${early})::date + ${days}::int where id = ${id}`);
    return id;
  };
  const lateIn = async (zone: string, id: string) => {
    await moveTo(zone);
    const { data } = await (await LIST(new Request('https://app.test/'))).json();
    return [(await ask(READ, id, {}, 'GET')).body.is_overdue, data.find((one: { id: string }) => one.id === id).is_overdue];
  };
  const [yesterday, today, paid] = [await due(-1), await due(0), await due(-1, 'paid')];
  expect(await lateIn(early, yesterday)).toEqual([true, true]);
  expect(await lateIn(early, today), 'the day that it is due').toEqual([false, false]);
  expect(await lateIn(ahead, today), 'where that day is over').toEqual([true, true]);
  expect(await lateIn(early, paid)).toEqual([false, false]);
  await as('resident');
  expect(await lateIn(early, yesterday)).toEqual([true, true]);
});

test('the list counts the month of the company, whatever it shows, only of the projects of this person', async () => {
  const other = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${other}, organization_id, 'user', client_id, 'Otra obra', 'Puebla', 100, 0.16, '2026-01-05', 30 from projects where id = ${company.project}`);
  const ids = [];
  for (let one = 0; one < 5; one += 1) ids.push((await create('1')).id);
  await run(sql`update estimates set project_id = ${other} where id = ${ids[4]}`);
  const month = async (query = '') => (await (await LIST(new Request(`https://app.test/${query}`))).json()).this_month;
  for (const zone of zones) {
    await moveTo(zone);
    // The first day, the last one, the day before, the day after, and the first one of another project.
    for (const [place, day] of [sql`first`, sql`next - 1`, sql`first - 1`, sql`next`, sql`first`].entries()) await run(sql`
      update estimates set issue_date = ${day}, due_date = ${day} from (select date_trunc('month', now() at time zone ${zone})::date as first, (date_trunc('month', now() at time zone ${zone}) + interval '1 month')::date as next) m where id = ${ids[place]}`);
    await as('admin');
    expect(await month()).toBe(3);
    expect(await month('?limit=1&status=paid&q=nada')).toBe(3);
    await as('resident');
    expect(await month()).toBe(2);
  }
});

test('one of $0 and one that was never approved are also cancelled', async () => {
  for (const status of ['draft', 'sent', 'rejected', 'paid']) {
    const { id } = await create('100');
    await run(sql`update estimates set amortization_rate = 1, amortization_cents = subtotal_cents, tax_cents = 0, total_cents = 0 where id = ${id}`);
    await run(sql`update estimates set status = ${status} where id = ${id}`);
    const [{ version }] = (await run(sql`select version from estimates where id = ${id}`)) as [{ version: number }];
    expect((await ask(CANCEL, id, { version, reason: 'Se midió mal' })).body.status).toBe('cancelled');
  }
});

test('a draft does not return an advance that is no longer collected', async () => {
  await run(sql`update projects set advance_rate = 0.3 where id = ${company.project}`);
  const advance = randomUUID();
  await run(sql`insert into receivables (id, organization_id, created_by, debtor_name, project_id, source_type, description, due_date, subtotal_cents, tax_cents, total_cents) values (${advance}, ${company.id}, 'user', 'Cliente', ${company.project}, 'advance', 'Anticipo', '2026-01-05', 3000000, 480000, 3480000)`);
  expect((await ask(PAY, advance, payment(34_800_00))).status).toBe(201);
  const { id, version } = await create();
  expect((await run(sql`select amortization_cents > 0 as yes from estimates where id = ${id}`))[0]!.yes).toBe(true);
  await run(sql`update receivable_payments set cancelled_at = now(), cancel_reason = 'Cheque devuelto' where receivable_id = ${advance}`);
  const refused = await ask(SEND, id, { version });
  expect([refused.body.error.code, await statusOf(id)]).toEqual(['INVALID_TRANSITION', 'draft']);
  const saved = await ask(PATCH, id, { version, issue_date: '2026-01-22', due_date: '2026-01-29', items: [{ budget_item_id: item, quantity: '40' }] }, 'PATCH');
  expect(saved.body.amortization_cents).toBe(0);
  expect((await ask(SEND, id, { version: saved.body.version })).status).toBe(200);
});

test('nobody sends back an estimate without seeing the last signature', async () => {
  const { id } = await sent();
  const { version } = await sign(id, 'client');
  await sign(id, 'contractor');
  expect((await ask(REOPEN, id, { version })).body.error.code).toBe('VERSION_CONFLICT');
});

test('what was sent is what is seen and signed, also when the budget changes later', async () => {
  const { id } = await sent();
  const seen = async () => ((await (await READ(new Request('https://app.test/'), { params: Promise.resolve({ id }) })).json()).items as object[])[0];
  const before = await seen();
  await run(sql`update budget_items set name = 'Otro concepto', unit = 'pza', quantity = quantity * 2, total_price_cents = total_price_cents * 2, total_cost_cents = total_cost_cents * 2 where id = ${item}`);
  expect(await seen()).toEqual(before);
  await sign(id, 'client');
  const [{ content }] = (await run(sql`select signed_content->'items'->0 as content from estimates where id = ${id}`)) as [{ content: object }];
  expect(content).toMatchObject({ name: 'Muros', progress: '0.4000' });
  // Going back to draft is what brings the budget of now.
  await ask(REOPEN, id, { version: (await sign(id, 'contractor')).version });
  expect(await seen()).toMatchObject({ name: 'Otro concepto', unit: 'pza' });
});

test('an advance that an estimate already returned is not cancelled', async () => {
  await run(sql`update projects set advance_rate = 0.3 where id = ${company.project}`);
  const advance = randomUUID();
  await run(sql`insert into receivables (id, organization_id, created_by, debtor_name, project_id, source_type, description, due_date, subtotal_cents, tax_cents, total_cents) values (${advance}, ${company.id}, 'user', 'Cliente', ${company.project}, 'advance', 'Anticipo', '2026-01-05', 3000000, 480000, 3480000)`);
  await ask(PAY, advance, payment(34_800_00));
  const { id } = await sent();
  // The check bounced: the client owes the advance again, and the estimate already took its part.
  await run(sql`update receivable_payments set cancelled_at = now(), cancel_reason = 'Cheque devuelto' where receivable_id = ${advance}`);
  await run(sql`update receivables set paid_cents = 0, status = 'open' where id = ${advance}`);
  const admin = await getAuthContext(await signIn(company, 'admin'));
  const cancel = async () => {
    const [{ version }] = (await run(sql`select version from receivables where id = ${advance}`)) as [{ version: number }];
    return cancelReceivable(admin, advance, { version, reason: 'Ya no habrá anticipo' }, db);
  };
  await expect(cancel()).rejects.toMatchObject({ code: 'INVALID_TRANSITION', message: 'Una estimación ya descontó este anticipo. Cancela primero la estimación.' });
  expect(await run(sql`select status from receivables where id = ${advance}`)).toEqual([{ status: 'open' }]);
  const [{ version }] = (await run(sql`select version from estimates where id = ${id}`)) as [{ version: number }];
  expect((await ask(CANCEL, id, { version, reason: 'Se rehace sin anticipo' })).status).toBe(200);
  expect(await cancel()).toMatchObject({ status: 'cancelled' });
});

test('the last one is not sent without the advance that was collected after it was saved', async () => {
  const { id, version } = await create('100');
  const advance = randomUUID();
  await run(sql`insert into receivables (id, organization_id, created_by, debtor_name, project_id, source_type, description, due_date, subtotal_cents, tax_cents, total_cents) values (${advance}, ${company.id}, 'user', 'Cliente', ${company.project}, 'advance', 'Anticipo', '2026-01-05', 300000, 48000, 348000)`);
  expect((await ask(PAY, advance, payment(3_480_00))).status).toBe(201);
  expect((await ask(SEND, id, { version })).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: expect.stringContaining('anticipo por descontar') });
  const saved = await ask(PATCH, id, { version, issue_date: '2026-01-22', due_date: '2026-01-29', items: [{ budget_item_id: item, quantity: '100' }] }, 'PATCH');
  expect(saved.body).toMatchObject({ amortization_cents: 3_000_00, total_cents: 8_120_00 });
  expect((await ask(SEND, id, { version: saved.body.version })).status).toBe(200);
});

/** An advance that the client owes, seen as the Admin sees it. Without VAT it is `net`. */
async function advanceOf(net = 3_000_00) {
  const advance = randomUUID();
  await run(sql`insert into receivables (id, organization_id, created_by, debtor_name, project_id, source_type, description, due_date, subtotal_cents, tax_cents, total_cents) values (${advance}, ${company.id}, 'user', 'Cliente', ${company.project}, 'advance', 'Anticipo', '2026-01-05', ${net}, ${net * 0.16}, ${net * 1.16})`);
  const admin = await getAuthContext(await signIn(company, 'admin'));
  const account = () => getReceivable(admin, advance, db);
  return { advance, admin, account, late: async () => (await account()).late_advance };
}

test('an advance collected after the last estimate says that the client would pay too much, and which estimate to cancel', async () => {
  const { advance, late } = await advanceOf();
  // While something is left to estimate, or the last one is a draft, the advance can still be returned.
  const part = await create('40');
  await ask(SEND, part.id, { version: part.version });
  expect(await late()).toBeNull();
  const { id, version } = await create('60');
  expect(await late()).toBeNull();
  const { folio, version: last } = (await ask(SEND, id, { version })).body;
  expect(await late()).toEqual({ estimate_id: id, folio, collected_cents: 0, obstacle: null });
  // It does not stop the payment, and what was collected without being returned is known.
  expect((await ask(PAY, advance, payment(3_480_00))).status).toBe(201);
  expect(await late()).toEqual({ estimate_id: id, folio, collected_cents: 3_000_00, obstacle: null });
  // Once cancelled, the one that takes its place returns it.
  expect((await ask(CANCEL, id, { version: last, reason: 'Se cobró un anticipo después' })).status).toBe(200);
  expect(await late()).toBeNull();
  const again = await create('60');
  expect((await ask(READ, again.id, {}, 'GET')).body).toMatchObject({ amortization_cents: 3_000_00 });
  await ask(SEND, again.id, { version: again.version });
  expect(await late()).toBeNull();
});

test('a last estimate with payments, or of a project that ended, is not offered to be cancelled', async () => {
  const { late } = await advanceOf();
  const { id } = await create('100');
  await run(sql`update estimates set status = 'approved', folio = 'EST-2026-0009' where id = ${id}`);
  await run(sql`insert into receivables (id, organization_id, created_by, debtor_name, project_id, source_type, source_id, description, due_date, subtotal_cents, tax_cents, total_cents, paid_cents, status) values (${randomUUID()}, ${company.id}, 'user', 'Cliente', ${company.project}, 'estimate', ${id}, 'Estimación', '2026-01-29', 1000000, 160000, 1160000, 100, 'partial')`);
  expect(await late()).toMatchObject({ estimate_id: id, obstacle: 'payments' });
  await run(sql`update receivables set paid_cents = 0, status = 'open' where source_id = ${id}`);
  expect(await late()).toMatchObject({ obstacle: null });
  // Of a project that takes no more estimates, cancelling it would lose what it charges.
  await run(sql`update projects set status = 'completed' where id = ${company.project}`);
  expect(await late()).toMatchObject({ obstacle: 'project' });
});

test('an advance that was returned and has to be collected again, because its payment did not arrive, is not late', async () => {
  const { advance, admin, account } = await advanceOf();
  expect((await ask(PAY, advance, payment(3_480_00))).status).toBe(201);
  const { id, version } = await create('100');
  expect((await ask(READ, id, {}, 'GET')).body).toMatchObject({ amortization_cents: 3_000_00 });
  await ask(SEND, id, { version });
  expect((await account()).late_advance).toBeNull();
  const [first] = (await account()).payments;
  await cancelCollection(admin, advance, first!.id, { version: first!.version, reason: 'El cheque no tuvo fondos' }, db);
  expect(await account()).toMatchObject({ pending_cents: 3_480_00, late_advance: null });
  // In parts that do not divide evenly either.
  for (const cents of [1_000_01, 2_479_99]) {
    expect((await ask(PAY, advance, payment(cents))).status).toBe(201);
    expect((await account()).late_advance).toBeNull();
  }
});

test('a last estimate that already returns all that it is worth is not offered to be cancelled', async () => {
  const { advance, late } = await advanceOf(11_000_00);
  expect((await ask(PAY, advance, payment(11_600_00))).status).toBe(201);
  const { id, version } = await create('100');
  expect((await ask(SEND, id, { version })).body).toMatchObject({ amortization_cents: 10_000_00, total_cents: 0 });
  expect(await late()).toMatchObject({ estimate_id: id, collected_cents: 0, obstacle: 'full' });
});
