import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as CHANGE_STATUS } from '@/app/api/employees/[id]/status/route';
import { GET } from '@/app/api/sync/pull/route';
import type { Role } from '@/core/shared/permissions';
import { forgetOldChanges, type SyncChange } from '@/core/sync/application/pull';
import { recordChange } from '@/db/activity';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import type { Transaction } from '@/db/tenant';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let user: string;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  await as('admin');
});
afterAll(() => db.$client.end());

const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query));
async function as(role: Role, projects: string[] = []) {
  const session = await signIn(company, role, projects);
  user = session.userId;
  vi.mocked(currentIdentity).mockResolvedValue(session);
}
async function pull(query: Record<string, string> = {}) {
  const answer = await GET(new Request(`https://app.test/?${new URLSearchParams({ user_id: user, organization_id: company.id, ...query })}`));
  return { status: answer.status, body: await answer.json() };
}
/** Asks for pages until there are no more, as the phone does. */
async function sync(cursor?: string, limit = '500') {
  const changes: SyncChange[] = [];
  for (let next = cursor; ; ) {
    const { status, body } = await pull({ limit, ...(next && { cursor: next }) });
    expect(status).toBe(200);
    expect(body.changes.length).toBeLessThanOrEqual(Number(limit) * 3);
    changes.push(...body.changes);
    next = body.next_cursor;
    if (!body.has_more) return { changes, cursor: next!, projects: body.project_ids as string[] };
  }
}
const names = (changes: SyncChange[]) => changes.map(({ type, id }) => `${type} ${id}`).sort();
/** Other tests have open transactions for a moment, and a change waits for the ones before it. */
const until = (cursor: string, expected: string[]) => expect.poll(async () => names((await sync(cursor)).changes), { timeout: 15_000 }).toEqual([...expected].sort());
async function addClient(tx: Transaction, name = 'Ana') {
  const id = randomUUID();
  await tx.execute(sql`insert into clients (id, organization_id, created_by, name, contact_name, phone) values (${id}, ${company.id}, 'user', ${name}, 'Ana', '5500000000')`);
  await recordChange(tx, { organizationId: company.id, userId: 'user', action: 'client.write', entityType: 'client', entityId: id, summary: 'Creó un cliente.' });
  return id;
}
async function addProject() {
  const id = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${id}, organization_id, 'user', client_id, 'Otra', 'Puebla', 987654, 0.16, '2026-01-05', 30 from projects where id = ${company.project}`);
  return id;
}
/** Where the material of a project is delivered. */
const placeOf = async (project: string) => `place ${(await run(sql`select id from inventory_locations where project_id = ${project}`)).rows[0]!.id}`;
async function addBudget() {
  const [category, item] = [randomUUID(), randomUUID()];
  await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${category}, ${company.id}, 'user', ${company.project}, 'Cimentación')`);
  await run(sql`insert into budget_items (id, organization_id, created_by, project_id, budget_category_id, name, unit, quantity, unit_cost_cents, unit_price_cents, total_cost_cents, total_price_cents)
    values (${item}, ${company.id}, 'user', ${company.project}, ${category}, 'Concreto', 'm³', 2, 123456, 234567, 246912, 469134)`);
  return { category, item };
}

test('the first download brings everything in pages, and then only what changed', async () => {
  await company.run(async (tx) => { for (const name of ['Ana', 'Beto', 'Caro']) await addClient(tx, name); });
  await run(sql`insert into quotes (id, organization_id, created_by, project_name, validity_days, advance_rate, markup_rate, tax_rate, created_at, updated_at) select gen_random_uuid(), ${company.id}, 'user', 'Casa', 30, 0, 0.25, 0.16, at, at from unnest(array[now(), now() - interval '61 days']) as at`);
  const concept = randomUUID();
  await run(sql`insert into concepts (id, organization_id, created_by, name, category, unit, cost_cents) values (${concept}, ${company.id}, 'user', 'Muro', 'Obra', 'm²', 100)`);
  await run(sql`with t as (insert into quote_templates (id, organization_id, created_by, name) values (gen_random_uuid(), ${company.id}, 'user', 'Casa') returning id)
    insert into quote_template_items (id, organization_id, created_by, template_id, concept_id, fixed_quantity) select gen_random_uuid(), ${company.id}, 'user', id, ${concept}, 1 from t`);
  // What was just saved could come twice while an older transaction is open.
  await expect.poll(async () => (await run(sql`select bool_and(xid < pg_snapshot_xmin(pg_current_snapshot())) as ended from change_log`)).rows[0]!.ended, { timeout: 15_000 }).toBe(true);
  const first = await sync(undefined, '2');
  const types = first.changes.map(({ type }) => type);
  expect(first.changes[0]).toEqual({ type: 'company', id: company.id, operation: 'upsert', record: { id: company.id, name: 'Constructora ficticia', timezone: 'America/Mexico_City', tax_rate: '0.16', auto_approve_limit_cents: 200_000, manager_approve_limit_cents: 2_000_000,
    // What the list needs to warn without a signal: no wage goes with it.
    schedule: { monday_hours: '8', tuesday_hours: '8', wednesday_hours: '8', thursday_hours: '8', friday_hours: '8', saturday_hours: '6', sunday_hours: '0' },
    overtime_limits: [['2027', 9], ['2028', 10], ['2029', 11], ['2030', 12]].map(([year, double_hours]) => ({ starts_on: `${year}-01-01`, double_hours, triple_hours: 4 })) } });
  expect(['client', 'concept', 'quote_template', 'quote', 'project', 'budget'].map((type) => types.filter((one) => one === type).length)).toEqual([4, 1, 1, 1, 1, 1]);
  expect(first.changes.filter(({ type }) => type.startsWith('quote'))).toMatchObject([{ record: { items: [{ concept_id: concept }] } }, { record: { items: [] } }]);
  expect(first.projects).toEqual([company.project]);
  await until(first.cursor, []);
  const id = await company.run((tx) => addClient(tx));
  await until(first.cursor, [`client ${id}`]);
  const quote = first.changes.find(({ type }) => type === 'quote')!.id;
  for (const [entityType, entityId, action] of [['quote', quote, 'quote.update'], ['project', company.project, 'project.update'], ['concept', concept, 'concept.write']] as const) {
    await company.run((tx) => recordChange(tx, { organizationId: company.id, userId: 'user', projectId: entityType === 'project' ? entityId : undefined, action, entityType, entityId, summary: 'Editó.' }));
  }
  const changed = [`client ${id}`, `quote ${quote}`, `project ${company.project}`, `budget ${company.project}`, `concept ${concept}`, await placeOf(company.project)];
  await until(first.cursor, changed);
  const { cursor, changes } = await sync(first.cursor, '1');
  expect(names(changes)).toEqual(changed.sort());
  await until(cursor, []);
  await run(sql`delete from clients where id = ${id}`);
  await company.run((tx) => recordChange(tx, { organizationId: company.id, userId: 'user', action: 'client.write', entityType: 'client', entityId: id, summary: 'Borró.', operation: 'delete' }));
  await until(cursor, [`client ${id}`]);
  expect((await sync(cursor)).changes).toEqual([{ type: 'client', id, operation: 'delete' }]);
});

test('a slow transaction that ends after a fast one is downloaded too', async () => {
  const { cursor } = await sync();
  let slow = '';
  let fast = '';
  await company.run(async (tx) => {
    slow = await addClient(tx, 'Lenta');
    fast = await company.run((other) => addClient(other, 'Rápida'));
    // The fast one waits, so the cursor never goes past the slow one.
    expect((await sync(cursor)).changes).toEqual([]);
  });
  await until(cursor, [`client ${slow}`, `client ${fast}`]);
});

test('a resident downloads only assigned projects, and no cost', async () => {
  const { category, item } = await addBudget();
  const other = await addProject();
  await as('resident', [company.project]);
  const { changes, projects, cursor } = await sync();
  expect(projects).toEqual([company.project]);
  expect(names(changes)).toEqual([`budget ${company.project}`, `company ${company.id}`, `crew ${company.project}`, await placeOf(company.project), `project ${company.project}`]);
  expect(changes.find(({ type }) => type === 'budget')).toMatchObject({ record: { categories: [{ id: category, name: 'Cimentación', items: 1, version: 1 }], items: [{ id: item, version: 1, budget_category_id: category, name: 'Concreto', unit: 'm³', quantity: '2' }] } });
  expect(JSON.stringify(changes.filter(({ type }) => type !== 'company'))).not.toMatch(/cents|rate|payment|123456|234567|246912|469134/);

  // A new project is asked for by itself. One that is not theirs does not exist.
  expect((await pull({ project_id: other })).status).toBe(404);
  await run(sql`insert into project_members (id, organization_id, created_by, project_id, team_member_id) select gen_random_uuid(), ${company.id}, 'user', ${other}, id from team_members where user_id = ${user}`);
  expect((await sync(cursor)).projects.sort()).toEqual([company.project, other].sort());
  const added = (await pull({ project_id: other })).body;
  expect([names(added.changes), added.next_cursor, added.has_more]).toEqual([[`budget ${other}`, `crew ${other}`, await placeOf(other), `project ${other}`], null, false]);
  await run(sql`update project_members set removed_at = now() where project_id = ${other}`);
  const change = (id: string) => company.run((tx) => recordChange(tx, { organizationId: company.id, userId: 'user', projectId: id, action: 'budget.update', entityType: 'budget_item', entityId: item, summary: 'Editó.' }));
  await change(other);
  await change(company.project);
  await until(cursor, [`budget ${company.project}`]);
  expect((await sync(cursor)).projects).toEqual([company.project]);
});

test('each person downloads the expenses that they can see', async () => {
  const spend = async (author: string, project: string | null, days = 0) => {
    const id = randomUUID();
    await run(sql`insert into transactions (id, organization_id, created_by, project_id, type, category, description, occurred_on, subtotal_cents, total_cents, payment_method, updated_at)
      values (${id}, ${company.id}, ${author}, ${project}, 'expense', 'materials', 'Cemento', '2026-01-18', 100, 100, 'cash', now() - ${days}::int * interval '1 day')`);
    return id;
  };
  const changed = (id: string, project: string) => company.run((tx) => recordChange(tx, { organizationId: company.id, userId: 'user', projectId: project, action: 'expense.create', entityType: 'expense', entityId: id, summary: 'Registró.' }));
  const other = await addProject();
  await as('resident', [company.project]);
  const [mine, theirs, elsewhere] = [await spend(user, company.project), await spend('user', company.project), await spend('user', other)];
  await spend(user, company.project, 61);
  const seen = (changes: SyncChange[]) => changes.filter(({ type }) => type === 'expense').map(({ id }) => id).sort();
  const { changes, cursor } = await sync();
  expect(seen(changes)).toEqual([mine]);
  // The phone adds up what the server saved on the same day, which starts at midnight in the company.
  const captured = async () => (await sync()).changes.flatMap((one) => (one.id === mine && one.operation === 'upsert' ? [(one.record as { captured_on?: string }).captured_on] : []));
  await run(sql`update transactions set created_at = '2026-01-20T05:59:59Z' where id = ${mine}`);
  expect(await captured()).toEqual(['2026-01-19']);
  await run(sql`update transactions set created_at = '2026-01-20T06:00:00Z' where id = ${mine}`);
  expect(await captured()).toEqual(['2026-01-20']);
  // New limits reach the phone, so it warns with the current ones.
  await run(sql`update organizations set auto_approve_limit_cents = 5 where id = ${company.id}`);
  await company.run((tx) => recordChange(tx, { organizationId: company.id, userId: 'user', action: 'organization.update', entityType: 'organization', entityId: company.id, summary: 'Cambió.' }));
  await until(cursor, [`company ${company.id}`]);
  // The change of another person's expense is not even mentioned.
  await changed(theirs, company.project);
  await changed(mine, company.project);
  await until(cursor, [`company ${company.id}`, `expense ${mine}`]);
  const { cursor: later } = await sync();
  const gone = await spend(user, other);
  await changed(gone, company.project);
  await expect.poll(async () => (await sync(later)).changes, { timeout: 15_000 }).toEqual([{ type: 'expense', id: gone, operation: 'delete' }]);
  await run(sql`delete from transactions where id = ${gone}`);
  await as('manager', [company.project]);
  const { cursor: before } = await sync();
  // It moved to a project where this person is not: the phone forgets it.
  const moved = await spend('user', other);
  await changed(moved, company.project);
  await expect.poll(async () => (await sync(before)).changes, { timeout: 15_000 }).toEqual([{ type: 'expense', id: moved, operation: 'delete' }]);
  await run(sql`delete from transactions where id = ${moved}`);
  expect(seen((await sync(undefined, '1')).changes)).toEqual([mine, theirs].sort());
  expect(seen((await pull({ project_id: company.project })).body.changes)).toEqual([mine, theirs].sort());
  await as('accountant');
  expect(seen((await sync()).changes)).toEqual([mine, theirs, elsewhere].sort());
});

test('another role, an old cursor or a broken one start again, and an ended access gets nothing', async () => {
  const { cursor } = await sync();
  await run(sql`update team_members set role = 'manager' where user_id = ${user}`);
  expect(await pull({ cursor })).toMatchObject({ status: 410, body: { error: { code: 'CURSOR_EXPIRED' } } });
  await run(sql`update team_members set role = 'admin' where user_id = ${user}`);
  const old = JSON.parse(Buffer.from(cursor, 'base64url').toString());
  const aged = (days: number) => Buffer.from(JSON.stringify({ ...old, at: Date.now() - days * 86_400_000 })).toString('base64url');
  expect([(await pull({ cursor: aged(88) })).status, (await pull({ cursor: aged(90) })).status, (await pull({ cursor: 'x' })).status, (await pull({ cursor: Buffer.from(JSON.stringify({ ...old, organization: randomUUID() })).toString('base64url') })).status, (await pull({ limit: '501' })).status]).toEqual([200, 410, 410, 410, 422]);
  // A phone that kept the lists without the status of each worker downloads them again.
  const { version: _, ...before } = old;
  expect((await pull({ cursor: Buffer.from(JSON.stringify(before)).toString('base64url') })).status).toBe(410);
  await run(sql`update team_members set status = 'revoked' where user_id = ${user}`);
  expect((await pull({ cursor })).body.error.code).toBe('MEMBERSHIP_REVOKED');
  // The phone of another account must not hear that it ended, nor receive anything.
  for (const [name, value] of [['user_id', 'ana'], ['organization_id', randomUUID()]] as const) expect(await pull({ [name]: value })).toMatchObject({ status: 403, body: { error: { code: 'FORBIDDEN' } } });
});

test('the log of changes keeps 90 days', async () => {
  const [old, recent] = await company.run(async (tx) => [await addClient(tx), await addClient(tx)]);
  await run(sql`insert into change_log (organization_id, entity_type, entity_id, operation, changed_at) values (${company.id}, 'client', ${old}, 'upsert', now() - interval '91 days'), (${company.id}, 'client', ${recent}, 'upsert', now() - interval '89 days')`);
  await forgetOldChanges(db);
  const { rows } = await run(sql`select entity_id, count(*)::int as n from change_log where entity_type = 'client' group by entity_id`);
  expect(Object.fromEntries(rows.map(({ entity_id, n }) => [entity_id, n]))).toEqual({ [old!]: 1, [recent!]: 2 });
});

test('the phone keeps who is in each list and the last lists, without wages', async () => {
  const other = await addProject();
  const [ana, luis] = [randomUUID(), randomUUID()];
  for (const [id, name] of [[ana, 'Ana'], [luis, 'Luis']]) await run(sql`insert into employees (id, organization_id, created_by, name, category, daily_wage_cents, pays_overtime, overtime_rate_cents) values (${id}, ${company.id}, 'user', ${name}, 'Fierrero', 43210, true, 5432)`);
  const assign = (id: string, project: string) => run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id) values (${randomUUID()}, ${company.id}, 'user', ${id}, ${project})`);
  const attend = async (id: string, project: string, ago: number) => {
    const { rows } = await run(sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, daily_wage_cents, updated_at) values (${randomUUID()}, ${company.id}, 'user', ${id}, ${project}, current_date - ${ago}::int, 0.5, 43210, now() - ${ago}::int * interval '1 day') returning id`);
    return rows[0]!.id as string;
  };
  await Promise.all([assign(ana, company.project), assign(luis, other)]);
  const [mine, theirs] = [await attend(ana, company.project, 1), await attend(luis, other, 1)];
  await attend(ana, company.project, 61);
  await as('resident', [company.project]);
  const { changes, cursor } = await sync(undefined, '2');
  const of = (type: string) => changes.filter((one) => one.type === type);
  expect(of('crew')).toEqual([{ type: 'crew', id: company.project, operation: 'upsert', record: { id: company.project, employees: [{ employee_id: ana, name: 'Ana', category: 'Fierrero', pays_overtime: true, status: 'active' }] } }]);
  expect(of('attendance')).toEqual([expect.objectContaining({ id: mine, record: expect.objectContaining({ project_id: company.project, employee_id: ana, name: 'Ana', day_fraction: '0.5', version: 1, is_paid: false, is_holiday: false }) })]);
  // A phone from before the limits of the extra hours downloads everything again.
  const old = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(cursor, 'base64url').toString()), version: 3 })).toString('base64url');
  expect((await pull({ cursor: old })).body.error.code).toBe('CURSOR_EXPIRED');
  // As a whole value: a random id may have the same digits inside.
  expect(JSON.stringify([of('crew'), of('attendance')])).not.toMatch(/wage|rate|[:"](43210|5432)[",}\]]/);

  const log = (entityType: 'employee' | 'attendance', entityId: string, projectId?: string) => company.run((tx) => recordChange(tx, { organizationId: company.id, userId: 'user', projectId, action: 'worker.write', entityType, entityId, summary: 'Cambió.' }));
  await log('employee', luis); // in no project of this person
  await log('attendance', theirs, other);
  await log('employee', ana);
  await until(cursor, [`crew ${company.project}`]);
  // Who stops being available is no longer marked by «Todos completos» in a phone that was up to date.
  await as('admin');
  expect((await CHANGE_STATUS(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ status: 'unavailable' }) }), { params: Promise.resolve({ id: ana }) })).status).toBe(200);
  await as('resident', [company.project]);
  await expect.poll(async () => (await pull({ cursor })).body.changes.find((one: SyncChange) => one.type === 'crew')?.record).toMatchObject({ employees: [{ employee_id: ana, status: 'unavailable' }] });
  await log('attendance', mine, company.project);
  await until(cursor, [`attendance ${mine}`, `crew ${company.project}`]);
  await as('manager', [other]);
  expect(names((await pull({ project_id: other })).body.changes)).toEqual([`attendance ${theirs}`, `budget ${other}`, `crew ${other}`, await placeOf(other), `project ${other}`]);
});

test('the phone of a manager only keeps the machines of their projects, also when one leaves', async () => {
  const other = await addProject();
  const [mine, theirs] = [randomUUID(), randomUUID()];
  for (const [id, project] of [[mine, company.project], [theirs, other]]) await run(sql`insert into equipment (id, organization_id, created_by, name, kind, ownership, monthly_cost_cents, monthly_hours, maintenance_interval, meter_unit, meter_value, project_id) values (${id}, ${company.id}, 'user', 'Retro', 'machinery', 'owned', 100, 160, 500, 'hours', 0, ${project})`);
  await as('manager', [company.project]);
  const { changes, cursor } = await sync(undefined, '2');
  expect(changes.filter(({ type }) => type === 'equipment').map(({ id }) => id)).toEqual([mine]);
  const log = (id: string, projectId: string) => company.run((tx) => recordChange(tx, { organizationId: company.id, userId: 'user', projectId, action: 'equipment.write', entityType: 'equipment', entityId: id, summary: 'Cambió.' }));
  await log(theirs, other);
  await run(sql`update equipment set project_id = ${other} where id = ${mine}`);
  await log(mine, company.project);
  // Nothing is said of the other one, and the phone forgets the one that left.
  await expect.poll(async () => (await sync(cursor)).changes.filter(({ type }) => type === 'equipment'), { timeout: 15_000 }).toEqual([{ type: 'equipment', id: mine, operation: 'delete' }]);
});

test('the phone keeps the logs of the last days of its projects', async () => {
  const other = await addProject();
  const write = async (project: string, ago: number) => (await run(sql`insert into daily_logs (id, organization_id, created_by, project_id, log_date, weather, updated_at) values (${randomUUID()}, ${company.id}, 'user', ${project}, current_date - ${ago}::int, 'sunny', now() - ${ago}::int * interval '1 day') returning id`)).rows[0]!.id as string;
  const [mine, theirs] = [await write(company.project, 1), await write(other, 1)];
  await write(company.project, 61);
  await run(sql`insert into daily_log_entries (id, organization_id, created_by, daily_log_id, kind, description) values (${randomUUID()}, ${company.id}, 'user', ${mine}, 'activity', 'Colado')`);
  await as('resident', [company.project]);
  const { changes, cursor } = await sync();
  expect(changes.filter(({ type }) => type === 'daily_log')).toMatchObject([{ id: mine, record: { project_id: company.project, status: 'draft', entries: [{ description: 'Colado', version: 1 }] } }]);
  const log = (entityId: string, projectId: string) => company.run((tx) => recordChange(tx, { organizationId: company.id, userId: 'user', projectId, action: 'daily_log.create', entityType: 'daily_log', entityId, summary: 'Cambió.' }));
  await log(theirs, other);
  await log(mine, company.project);
  await until(cursor, [`daily_log ${mine}`]);
  await as('accountant', []);
  expect((await sync()).changes.filter(({ type }) => type === 'daily_log')).toEqual([]);
});

test('the phone keeps the open orders of its projects and of the warehouses, and forgets the one that leaves', async () => {
  const other = await addProject();
  const [supplier, warehouse] = [randomUUID(), randomUUID()];
  await run(sql`insert into suppliers (id, organization_id, created_by, name) values (${supplier}, ${company.id}, 'user', 'Materiales del Centro')`);
  await run(sql`insert into inventory_locations (id, organization_id, created_by, name, kind) values (${warehouse}, ${company.id}, 'user', 'Bodega Norte', 'warehouse')`);
  const order = async (project: string | null, status = 'draft') => {
    const { rows } = await run(sql`insert into purchase_orders (id, organization_id, created_by, supplier_id, project_id, location_id, status, updated_at)
      select ${randomUUID()}, ${company.id}, 'user', ${supplier}, ${project}, id, ${status}, now() - interval '61 days' from inventory_locations where ${project ? sql`project_id = ${project}` : sql`id = ${warehouse}`} returning id`);
    return rows[0]!.id as string;
  };
  const [mine, stored, theirs] = [await order(company.project), await order(null, 'approved'), await order(other)];
  await order(company.project, 'closed');
  await as('resident', [company.project]);
  const { changes, cursor } = await sync(undefined, '2');
  const of = (list: SyncChange[], type: string) => list.filter((one) => one.type === type).map(({ id }) => id).sort();
  expect(of(changes, 'purchase_order')).toEqual([mine, stored].sort());
  expect(changes.filter(({ type }) => type === 'place').map(({ id }) => `place ${id}`).sort()).toEqual([await placeOf(company.project), `place ${warehouse}`].sort());
  expect(of((await pull({ project_id: company.project })).body.changes, 'purchase_order')).toEqual([mine]);
  await run(sql`update purchase_orders set project_id = ${other}, location_id = (select location_id from purchase_orders where id = ${theirs}) where id = ${mine}`);
  await company.run((tx) => recordChange(tx, { organizationId: company.id, userId: 'user', projectId: other, action: 'order.update', entityType: 'purchase_order', entityId: mine, summary: 'Editó.' }));
  await expect.poll(async () => (await sync(cursor)).changes, { timeout: 15_000 }).toEqual([{ type: 'purchase_order', id: mine, operation: 'delete' }]);
});
