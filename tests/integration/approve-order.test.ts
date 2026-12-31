import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as CANCEL } from '@/app/api/purchase-orders/[id]/cancel/route';
import { POST as DECIDE } from '@/app/api/purchase-orders/[id]/decide/route';
import { POST as REOPEN } from '@/app/api/purchase-orders/[id]/reopen/route';
import { GET as READ, PATCH as EDIT } from '@/app/api/purchase-orders/[id]/route';
import { POST as SUBMIT } from '@/app/api/purchase-orders/[id]/submit/route';
import { POST as CREATE } from '@/app/api/purchase-orders/route';
import { POST as PUSH } from '@/app/api/sync/push/route';
import { watchAll } from '@/core/notifications/application/watch';
import type { Role } from '@/core/shared/permissions';
import { schemaVersion } from '@/core/sync/domain/protocol';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let [supplier, site, warehouse, cement, part] = ['', '', '', '', ''];
/** Who is using the app. */
let me = '';
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  supplier = await add('suppliers', { name: 'Materiales del Centro' });
  warehouse = await add('inventory_locations', { name: 'Bodega Norte', kind: 'warehouse' });
  site = (await run(sql`select id from inventory_locations where project_id = ${company.project}`))[0]!.id as string;
  part = await add('budget_categories', { project_id: company.project, name: 'Cimentación' });
  cement = await add('products', { supplier_id: supplier, name: 'Cemento', unit: 'bulto', current_price_cents: 1 });
});
afterAll(() => db.$client.end());

async function as(role: Role, projects = [company.project]) {
  const session = await signIn(company, role, projects);
  me = session.userId;
  vi.mocked(currentIdentity).mockResolvedValue(session);
  return session;
}
const back = (session: Awaited<ReturnType<typeof as>>) => { me = session.userId; vi.mocked(currentIdentity).mockResolvedValue(session); };
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function add(table: string, fields: Record<string, unknown>) {
  const id = randomUUID();
  const all = Object.entries({ id, organization_id: company.id, created_by: 'user', ...fields });
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(all.map(([name]) => sql.identifier(name)), sql`, `)}) values (${sql.join(all.map(([, value]) => sql`${value}`), sql`, `)})`);
  return id;
}
/** A draft of this person with that total, VAT included. */
async function draft(total: number, place = site) {
  const project = place === site ? company.project : null;
  const id = await add('purchase_orders', { created_by: me, supplier_id: supplier, project_id: project, location_id: place, tax_rate: 0, subtotal_cents: total, total_cents: total });
  await add('purchase_order_items', { order_id: id, product_id: cement, budget_category_id: project && part, product_name: 'Cemento', unit: 'bulto', quantity: 1, unit_price_cents: total, total_cents: total });
  return id;
}
const draftOf = async (session: Awaited<ReturnType<typeof as>>) => { const id = await draft(1); await run(sql`update purchase_orders set created_by = ${session.userId}, version = 1 where id = ${id}`); return id; };
async function ask(route: typeof SUBMIT | typeof READ, id: string, body?: object) {
  const answer = await route(new Request('https://app.test/', body && { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
  return { status: answer.status, body: await answer.json() };
}
const submit = async (id: string, version = 1) => (await ask(SUBMIT, id, { version })).body;
const send = async (total: number, place = site) => submit(await draft(total, place));
const decide = (id: string, version: number, body: object = { decision: 'approved' }) => ask(DECIDE, id, { version, ...body });

test('the limits are the ones of the expenses, for what each person orders in a day', async () => {
  await as('resident');
  expect(await send(2_000_00)).toMatchObject({ status: 'approved', required_approver: null, folio: expect.stringMatching(/^PED-\d{4}-0001$/), approved_at: expect.any(String) });
  // Splitting an order does not avoid the approval.
  expect(await send(1)).toMatchObject({ status: 'pending_approval', required_approver: 'manager', approved_at: null });
  await as('resident');
  expect(await send(20_000_00)).toMatchObject({ status: 'pending_approval', required_approver: 'manager' });
  expect(await send(1)).toMatchObject({ required_approver: 'admin' });
  await as('manager');
  expect(await send(2_000_01)).toMatchObject({ status: 'pending_approval', required_approver: 'admin' });
  // A manager only reaches what belongs to a project.
  await as('resident');
  expect(await send(2_000_01, warehouse)).toMatchObject({ required_approver: 'admin' });
  await as('admin');
  expect(await send(90_000_00)).toMatchObject({ status: 'approved' });
});

test('a price written below the one of the catalog does not avoid the approval', async () => {
  await run(sql`update products set current_price_cents = 18500`);
  await as('resident');
  const id = await draft(0);
  await run(sql`update purchase_order_items set quantity = 10, unit_price_cents = 0, total_cents = 0 where order_id = ${id}`);
  await run(sql`update purchase_orders set tax_rate = 0.16 where id = ${id}`);
  expect(await submit(id, 2)).toMatchObject({ status: 'pending_approval', required_approver: 'manager', total_cents: 0 }); // counts as $2,146
  // One within the limit counts for the next ones of the day with that price too.
  await as('resident');
  const cheap = await draft(0);
  await run(sql`update purchase_order_items set quantity = 10, unit_price_cents = 0, total_cents = 0 where order_id = ${cheap}`);
  expect(await submit(cheap)).toMatchObject({ status: 'approved' }); // $1,850
  expect(await send(200_00)).toMatchObject({ status: 'pending_approval' });
  expect(await send(150_01)).toMatchObject({ status: 'pending_approval' });
});

test('lowering the price of the catalog before ordering does not avoid the approval', async () => {
  const { userId } = await as('resident');
  const price = async (cents: number, author: string, at: string) => {
    await add('product_prices', { product_id: cement, price_cents: cents, created_by: author, created_at: at });
    await run(sql`update products set current_price_cents = ${cents} where id = ${cement}`);
  };
  const ten = async () => {
    const id = await draft(10);
    await run(sql`update purchase_order_items set quantity = 10, unit_price_cents = 1 where order_id = ${id}`);
    return submit(id);
  };
  await price(210_00, 'office', '2026-01-10T10:00:00Z');
  await price(1, userId, '2026-01-10T11:00:00Z');
  expect(await ten()).toMatchObject({ status: 'pending_approval', required_approver: 'manager', total_cents: 10 }); // counts as $2,100
  // When somebody else confirms that it is cheaper, it is.
  await as('resident');
  await price(20_00, 'office', '2026-01-10T12:00:00Z');
  expect(await ten()).toMatchObject({ status: 'approved' });
});

test('two orders that arrive together are not both under the limit', async () => {
  await as('resident');
  for (const place of [site, warehouse]) {
    const ids = [await draft(1_500_00, place), await draft(1_500_00, place)];
    expect((await Promise.all(ids.map((id) => submit(id)))).map(({ status }) => status).sort()).toEqual(['approved', 'pending_approval']);
  }
});

test('an order is sent once, with something to order, by who made it', async () => {
  await as('resident');
  const id = await draft(5_000_00);
  const first = await submit(id);
  expect(await submit(id)).toEqual(first);
  const twice = await draft(1);
  expect((await Promise.all([submit(twice), submit(twice)])).map(({ version }) => version)).toEqual([2, 2]);
  expect((await ask(SUBMIT, id, { version: first.version })).body.error.code).toBe('INVALID_TRANSITION');
  expect((await ask(EDIT as typeof SUBMIT, id, { version: first.version, supplier_id: supplier, location_id: site, required_date: null, notes: null, items: [] })).body.error.code).toBe('INVALID_TRANSITION');
  const empty = await draft(0);
  await run(sql`delete from purchase_order_items where order_id = ${empty}`);
  expect((await submit(empty)).error.fields).toEqual({ items: 'Agrega al menos un material.' });
  const mine = await draft(1);
  expect((await ask(SUBMIT, mine, { version: 7 })).body.error.code).toBe('VERSION_CONFLICT');
  await as('resident');
  expect((await ask(SUBMIT, mine, { version: 1 })).status).toBe(403);
  await as('accountant');
  expect((await ask(SUBMIT, mine, { version: 1 })).status).toBe(403);
  await run(sql`update projects set status = 'suspended' where id = ${company.project}`);
  await as('admin');
  expect((await submit(mine)).error.code).toBe('INVALID_TRANSITION');
});

test('the manager approves up to the limit, and nobody their own', async () => {
  const resident = await as('resident');
  const [small, large] = [await send(5_000_00), await send(30_000_00)];
  expect((await decide(small.id, small.version)).status).toBe(403);
  await as('manager');
  const own = await send(5_000_00);
  expect([(await decide(own.id, own.version)).status, (await decide(large.id, large.version)).status]).toEqual([403, 403]);
  expect((await decide(small.id, small.version + 1)).body.error.code).toBe('VERSION_CONFLICT');
  const { body } = await decide(small.id, small.version);
  expect(body).toMatchObject({ status: 'approved', approved_at: expect.any(String) });
  expect((await decide(small.id, small.version)).body).toEqual(body);
  expect((await decide(small.id, body.version, { decision: 'rejected', reason: 'Ya no' })).body.error.code).toBe('INVALID_TRANSITION');
  await as('manager', []);
  expect((await decide(large.id, large.version)).status).toBe(404);
  await as('admin');
  expect((await decide(large.id, large.version, { decision: 'rejected', reason: ' ' })).status).toBe(422);
  expect((await decide(large.id, large.version, { decision: 'rejected', reason: 'Pide menos cemento' })).body).toMatchObject({ status: 'rejected', status_reason: 'Pide menos cemento', approved_at: null });
  expect((await decide(own.id, own.version)).status).toBe(200);
  back(resident);
  expect((await run(sql`select title, body from notifications where user_id = ${me} order by created_at`))).toEqual([
    { title: 'Pedido autorizado', body: `${small.folio} · Materiales del Centro` }, { title: 'Corrige un pedido', body: `${large.folio}: Pide menos cemento` }]);
  // A project that stopped does not get material, but its order can be refused.
  const late = await send(3_000_00);
  await run(sql`update projects set status = 'suspended' where id = ${company.project}`);
  await as('admin');
  expect((await decide(late.id, late.version)).body.error.code).toBe('INVALID_TRANSITION');
  expect((await decide(late.id, late.version, { decision: 'rejected', reason: 'La obra paró' })).status).toBe(200);
  await run(sql`update projects set status = 'active' where id = ${company.project}`);
  back(resident);
  // What was refused does not count for the limit of the day.
  expect(await send(14_000_00)).toMatchObject({ required_approver: 'manager' });
});

/** Drafts written through the app, of cement at $100 and without VAT, so that each correction leaves its trace. */
async function written() {
  await run(sql`update products set current_price_cents = 10000`);
  await company.run((tx) => tx.execute(sql`update organizations set tax_rate = 0 where id = ${company.id}`));
  const body = (quantity: number, unit_price_cents = 100_00) => ({ supplier_id: supplier, location_id: site, required_date: null, notes: null, items: [{ id: randomUUID(), product_id: cement, budget_category_id: part, quantity: String(quantity), unit_price_cents }] });
  const create = async (quantity: number, cents?: number) => (await (await CREATE(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), ...body(quantity, cents) }) }))).json()) as { id: string; version: number };
  const edit = async (id: string, version: number, quantity: number, cents?: number) => (await ask(EDIT as typeof SUBMIT, id, { version, ...body(quantity, cents) })).body;
  return { body, create, edit };
}

test('an order that a manager corrects over the direct limit is for an Admin', async () => {
  const { create, edit } = await written();
  const [resident, manager] = [await as('resident'), await as('manager')];
  back(resident);
  const { id } = await create(19);
  back(manager);
  await edit(id, 1, 20);
  await edit(id, 2, 21);
  back(resident);
  // What the resident changes later does not make it theirs.
  await edit(id, 3, 22);
  const sent = await submit(id, 4);
  expect(sent).toMatchObject({ status: 'pending_approval', required_approver: 'admin', total_cents: 2_200_00 });
  for (const one of [manager, await as('manager')]) { back(one); expect((await decide(id, sent.version)).body.error).toMatchObject({ code: 'FORBIDDEN', message: 'Este pedido lo autoriza un Admin.' }); }
  await as('admin');
  expect((await decide(id, sent.version)).body.status).toBe('approved');
});

test('neither a low price nor a phone hides that a manager raised it', async () => {
  const { body, create, edit } = await written();
  const [resident, manager] = [await as('resident'), await as('manager')];
  back(resident);
  const [cheap, offline] = [await create(10), await create(10)];
  back(manager);
  expect(await edit(cheap.id, 1, 100, 1)).toMatchObject({ total_cents: 1_00 });
  const operation = { id: randomUUID(), type: 'purchase_order.upsert', created_at: new Date().toISOString(), payload: { id: offline.id, version: 1, ...body(30) } };
  const pushed = await (await PUSH(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ schema_version: schemaVersion, device_id: 'phone', user_id: manager.userId, organization_id: company.id, operations: [operation] }) }))).json();
  expect(pushed.results).toMatchObject([{ status: 'applied' }]);
  back(resident);
  for (const { id } of [cheap, offline]) expect(await submit(id, 2)).toMatchObject({ required_approver: 'admin' });
});

test('a manager still corrects and authorizes what the resident took over the limit', async () => {
  const { create, edit } = await written();
  const [resident, manager, admin] = [await as('resident'), await as('manager'), await as('admin')];
  /** What each one leaves, one after the other, and who has to authorize it. */
  const approver = async (...steps: [typeof resident, number][]) => {
    back(resident);
    await run(sql`update purchase_orders set submitted_on = '2026-01-01' where submitted_by = ${resident.userId}`);
    const { id } = await create(steps[0]![1]);
    for (const [index, [who, quantity]] of steps.slice(1).entries()) { back(who); await edit(id, index + 1, quantity); }
    back(resident);
    const sent = await submit(id, steps.length);
    return [sent.required_approver, id, sent.version] as const;
  };
  const [needed, id, version] = await approver([resident, 50], [manager, 40]);
  expect(needed).toBe('manager');
  back(manager);
  expect((await decide(id, version)).body.status).toBe('approved');
  // Within the limit nobody is needed, and one that went back under it starts again.
  expect((await approver([resident, 10], [manager, 20]))[0]).toBeNull();
  expect((await approver([resident, 10], [manager, 30], [resident, 10], [resident, 30]))[0]).toBe('manager');
  expect((await approver([resident, 50], [manager, 10], [manager, 30]))[0]).toBe('admin');
  // What an Admin raised is not the manager's own.
  expect((await approver([resident, 10], [admin, 30]))[0]).toBe('manager');
  // Any raise counts, also of one that was already over the limit.
  expect((await approver([resident, 50], [manager, 60]))[0]).toBe('admin');
  expect((await approver([resident, 50], [manager, 60], [resident, 50]))[0]).toBe('manager');
});

test('who can approve is told while it waits', async () => {
  const [manager, admin] = [await as('manager'), await as('admin')];
  await as('resident');
  const [small, large] = [await send(5_000_00), await send(30_000_00)];
  const told = async (userId: string) => { await watchAll(db, [company.id]); return (await run(sql`select entity_id, title from notifications where user_id = ${userId} and entity_type = 'purchase_order' and resolved_at is null`)).map(({ entity_id, title }) => [entity_id, title]).sort(); };
  expect(await told(manager.userId)).toEqual([[small.id, 'Pedido por autorizar']]);
  expect((await told(admin.userId)).map(([id]) => id)).toEqual([small.id, large.id].sort());
  back(manager);
  await decide(small.id, small.version);
  expect(await told(manager.userId)).toEqual([]);
});

test('editing an approved order starts its approval again', async () => {
  const resident = await as('resident');
  const order = await send(5_000_00);
  expect((await ask(REOPEN, order.id, { version: order.version })).body.error.code).toBe('INVALID_TRANSITION');
  await as('manager');
  const { body: approved } = await decide(order.id, order.version);
  back(resident);
  expect((await ask(REOPEN, order.id, { version: approved.version })).status).toBe(403);
  await as('admin');
  const { body: open } = await ask(REOPEN, order.id, { version: approved.version });
  expect(open).toMatchObject({ status: 'draft', folio: order.folio, required_approver: null, approved_at: null, approver: null, submitted_by: null });
  expect((await ask(REOPEN, order.id, { version: approved.version })).body).toEqual(open);
  back(resident);
  const again = await submit(order.id, open.version);
  expect(again).toMatchObject({ status: 'pending_approval', folio: order.folio });
  await as('manager');
  const { body: refused } = await decide(order.id, again.version, { decision: 'rejected', reason: 'Falta la grava' });
  back(resident);
  expect((await ask(REOPEN, order.id, { version: refused.version })).body).toMatchObject({ status: 'draft', status_reason: null });
});

test('an order is cancelled with a reason, by who made it until it is approved', async () => {
  const resident = await as('resident');
  const [waiting, approved] = [await send(5_000_00), await send(6_000_00)];
  expect((await ask(CANCEL, waiting.id, { version: waiting.version, reason: '' })).status).toBe(422);
  const { body } = await ask(CANCEL, waiting.id, { version: waiting.version, reason: 'Ya no hace falta' });
  expect(body).toMatchObject({ status: 'cancelled', status_reason: 'Ya no hace falta' });
  expect((await ask(CANCEL, waiting.id, { version: waiting.version, reason: 'Ya no hace falta' })).body).toEqual(body);
  expect((await ask(REOPEN, waiting.id, { version: body.version })).body.error.code).toBe('INVALID_TRANSITION');
  // One that was never sent has no folio.
  expect((await ask(CANCEL, await draft(1), { version: 1, reason: 'Lo hice dos veces' })).body).toMatchObject({ status: 'cancelled', folio: null });
  for (const [route, extra] of [[CANCEL, { reason: 'Tarde' }], [REOPEN, {}]] as const) expect((await ask(route, approved.id, { version: approved.version + 1, ...extra })).body.error.code).toBe('VERSION_CONFLICT');
  await as('manager');
  const { version } = (await decide(approved.id, approved.version)).body;
  back(resident);
  expect((await ask(CANCEL, approved.id, { version, reason: 'Me equivoqué' })).status).toBe(403);
  await as('resident');
  expect((await ask(CANCEL, await draftOf(resident), { version: 1, reason: 'No es mío' })).status).toBe(403);
  await as('manager');
  expect((await ask(CANCEL, approved.id, { version, reason: 'Cambió el proveedor' })).body.status).toBe('cancelled');
  expect(await run(sql`select title, body from notifications where user_id = ${resident.userId} and title = 'Pedido cancelado'`)).toEqual([{ title: 'Pedido cancelado', body: `${approved.folio}: Cambió el proveedor` }]);
});

test('what was already received is neither edited nor cancelled', async () => {
  await as('admin');
  const order = await send(5_000_00);
  await add('receptions', { order_id: order.id, received_at: '2026-01-30T16:00:00Z', received_by: 'user' });
  for (const route of [REOPEN, CANCEL]) expect((await ask(route, order.id, { version: order.version, ...(route === CANCEL && { reason: 'Tarde' }) })).body.error.code).toBe('INVALID_TRANSITION');
});

test('what was ordered before that day does not hide that a manager raised another order', async () => {
  const { create, edit } = await written();
  const [resident, manager] = [await as('resident'), await as('manager')];
  back(resident);
  expect(await submit((await create(19)).id)).toMatchObject({ required_approver: null });
  const { id } = await create(1);
  back(manager);
  await edit(id, 1, 5);
  back(resident);
  expect(await submit(id, 2)).toMatchObject({ status: 'pending_approval', required_approver: 'admin' });
});

test('an order with a product that the same person registered waits until somebody else confirms its price', async () => {
  const [resident, manager, admin] = [await as('resident'), await as('manager'), await as('admin')];
  const registered = (who: typeof resident) => run(sql`update products set created_by = ${who.userId}, current_price_cents = 100 where id = ${cement}`);
  await registered(resident);
  await add('product_prices', { product_id: cement, price_cents: 100, created_by: resident.userId });
  back(resident);
  const first = await draft(100);
  const sent = await submit(first);
  expect(sent).toMatchObject({ status: 'pending_approval', required_approver: 'manager' });
  // What somebody else orders does not wait for it, and approves nothing.
  back(await as('resident'));
  expect(await send(100)).toMatchObject({ status: 'approved' });
  back(resident);
  expect(await send(100)).toMatchObject({ required_approver: 'manager' });
  back(manager);
  await decide(first, sent.version, { decision: 'rejected', reason: 'Revisa el precio.' });
  back(resident);
  const second = await send(100);
  back(manager);
  expect((await decide(second.id, second.version)).body.status).toBe('approved');
  back(resident);
  expect(await send(100)).toMatchObject({ status: 'approved', required_approver: null });
  // A price lower than the one that was authorized is not confirmed. One that somebody else records is.
  await run(sql`update products set current_price_cents = 50 where id = ${cement}`);
  expect(await send(50)).toMatchObject({ required_approver: 'manager' });
  await add('product_prices', { product_id: cement, price_cents: 50, created_by: manager.userId });
  expect(await send(50)).toMatchObject({ status: 'approved' });

  // A manager needs an Admin for theirs, and an Admin nobody.
  cement = await add('products', { supplier_id: supplier, name: 'Mortero', unit: 'bulto', current_price_cents: 100 });
  await registered(manager);
  await add('product_prices', { product_id: cement, price_cents: 100, created_by: manager.userId });
  back(manager);
  expect(await send(100)).toMatchObject({ required_approver: 'admin' });
  // Nobody confirms their own price.
  await run(sql`update purchase_orders set approved_by = ${manager.userId}`);
  expect(await send(100)).toMatchObject({ required_approver: 'admin' });
  await registered(admin);
  back(admin);
  expect(await send(100)).toMatchObject({ status: 'approved', required_approver: null });
});

test('authorizing an order written below the catalog does not confirm the price of its product', async () => {
  const [resident, manager] = [await as('resident'), await as('manager')];
  await run(sql`update products set created_by = ${resident.userId}, current_price_cents = 100 where id = ${cement}`);
  await add('product_prices', { product_id: cement, price_cents: 100, created_by: resident.userId });
  back(resident);
  const low = await send(1);
  back(manager);
  expect((await decide(low.id, low.version)).body.status).toBe('approved');
  back(resident);
  expect(await send(100)).toMatchObject({ status: 'pending_approval', required_approver: 'manager' });
});

test('a manager does not put their own product in the order of a resident to avoid the approval', async () => {
  const { create, edit } = await written();
  const [resident, manager] = [await as('resident'), await as('manager')];
  await run(sql`update products set created_by = ${manager.userId} where id = ${cement}`);
  back(resident);
  const { id } = await create(1);
  expect(await submit((await create(1)).id)).toMatchObject({ status: 'approved' });
  back(manager);
  await edit(id, 1, 2);
  back(resident);
  expect(await submit(id, 2)).toMatchObject({ status: 'pending_approval', required_approver: 'admin' });
});
