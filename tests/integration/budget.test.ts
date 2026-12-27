import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as audit } from '@/app/api/audit/route';
import * as category from '@/app/api/projects/[id]/budget-categories/[lineId]/route';
import * as categories from '@/app/api/projects/[id]/budget-categories/route';
import * as item from '@/app/api/projects/[id]/budget-items/[lineId]/route';
import * as items from '@/app/api/projects/[id]/budget-items/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  await as('admin');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project], where = company) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(where, role, projects));
type Handler = (request: Request, context: { params: Promise<{ id: string; lineId: string }> }) => Promise<Response>;
async function call(handler: Handler, { line = '', body, query = '', project = company.project }: { line?: string; body?: unknown; query?: string; project?: string } = {}) {
  const answer = await handler(new Request(`https://app.test/${query}`, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id: project, lineId: line }) });
  return { status: answer.status, body: answer.status === 204 ? null : await answer.json() };
}
const addCategory = async (name: string) => (await call(categories.POST, { body: { id: randomUUID(), name } })).body.id as string;
const concept = (budget_category_id: string, changes = {}) => ({ budget_category_id, name: 'Concreto', unit: 'm³', quantity: '2.5', unit_cost_cents: 200_001, unit_price_cents: 250_000, ...changes });
const addItem = async (budget_category_id: string, changes = {}) => (await call(items.POST, { body: { id: randomUUID(), ...concept(budget_category_id, changes) } })).body;

test('the budget adds up its concepts and keeps who changed it', async () => {
  const id = randomUUID();
  const answers = [await call(categories.POST, { body: { id, name: 'Cimentación' } }), await call(categories.POST, { body: { id, name: 'Cimentación' } })];
  expect(answers.map(({ status }) => status)).toEqual([201, 200]);
  const saved = await addItem(id);
  expect(saved).toMatchObject({ quantity: '2.5', total_cost_cents: 500_003, total_price_cents: 625_000, version: 1 });
  const edited = await call(item.PATCH, { line: saved.id, body: { version: 1, ...concept(id, { quantity: '3' }) } });
  expect(edited.body).toMatchObject({ version: 2, total_cost_cents: 600_003, total_price_cents: 750_000 });
  const late = await call(item.PATCH, { line: saved.id, body: { version: 1, ...concept(id) } });
  expect([late.status, late.body.error.current.quantity]).toEqual([409, '3']);
  await company.run((tx) => tx.execute(sql`update budget_categories set adjustment_cents = -3 where id = ${id}`));
  expect((await call(categories.GET)).body).toEqual({ budget_cents: 600_000, data: [{ id, version: 2, name: 'Cimentación', items: 1, adjustment_cents: -3, budget_cents: 600_000 }] });
  expect((await call(category.PATCH, { line: id, body: { version: 2, name: 'Cimientos' } })).body.name).toBe('Cimientos');
  const { rows } = await company.run((tx) => tx.execute(sql`select summary, project_id, changes -> 'total_cost_cents' as cost from audit_log order by created_at`));
  expect(rows.map(({ summary }) => summary)).toEqual(['Agregó la partida Cimentación.', 'Agregó Concreto a la partida Cimentación.', 'Editó Concreto del presupuesto.', 'Cambió el nombre de la partida Cimentación a Cimientos.']);
  expect(rows[2]).toMatchObject({ project_id: company.project, cost: { from: 500_003, to: 600_003 } });
});

test('adjusting a category needs a reason and keeps the amount it had', async () => {
  const line = await addCategory('Cimentación');
  await addItem(line);
  const budget = async () => (await call(categories.GET)).body.data[0];
  const change = (version: number, changes: object) => call(category.PATCH, { line, body: { version, budget_cents: 9_850_000, previous_budget_cents: 500_003, reason: 'Más excavación de la prevista', ...changes } });
  expect(Object.keys((await change(1, { reason: ' ' })).body.error.fields)).toEqual(['reason']);
  expect(Object.keys((await change(1, { budget_cents: -1 })).body.error.fields)).toEqual(['budget_cents']);
  expect((await change(1, {})).body.version).toBe(2);
  expect(await budget()).toMatchObject({ budget_cents: 9_850_000, adjustment_cents: 9_349_997 });
  const late = await change(1, { budget_cents: 1 });
  expect([late.status, late.body.error.current.budget_cents]).toEqual([409, 9_850_000]);
  expect((await change(2, { budget_cents: 100, previous_budget_cents: 9_850_000 })).status).toBe(200); // less than its concepts
  expect((await change(3, { budget_cents: 100, previous_budget_cents: 100 })).body.version).toBe(3); // the same amount changes nothing
  // Someone added a concept after this person opened the budget.
  const unseen = await change(3, { budget_cents: 50, previous_budget_cents: 99 });
  expect([unseen.status, unseen.body.error.current.budget_cents]).toEqual([409, 100]);
  expect(await budget()).toMatchObject({ budget_cents: 100, adjustment_cents: -499_903 });
  const [{ id: only }] = (await call(items.GET)).body.data;
  const refused = [await call(item.DELETE, { line: only, query: '?version=1' }), await call(item.PATCH, { line: only, body: { version: 1, ...concept(line, { quantity: '1' }) } })];
  expect(refused.map(({ body }) => body.error.message)).toEqual(Array(2).fill('El presupuesto de Cimentación quedaría en negativo. Ajusta primero su importe.'));
  const { rows } = await company.run((tx) => tx.execute(sql`select summary, changes from audit_log where summary like 'Ajustó%' order by created_at`));
  expect(rows).toHaveLength(2);
  expect(rows[0]).toEqual({ summary: 'Ajustó el presupuesto de la partida Cimentación.', changes: { budget_cents: { from: 500_003, to: 9_850_000 }, reason: { from: null, to: 'Más excavación de la prevista' } } });
});

test('concepts come in the order in which they were added, by pages', async () => {
  const [one, two] = [await addCategory('Muros'), await addCategory('Losas')];
  for (const [i, line] of [one, two, one].entries()) await addItem(line, { name: `Concepto ${i}` });
  const first = (await call(items.GET, { query: '?limit=2' })).body;
  const second = (await call(items.GET, { query: `?limit=2&cursor=${first.next_cursor}` })).body;
  const names = ({ data }: { data: { name: string }[] }) => data.map(({ name }) => name);
  expect([names(first), names(second), second.next_cursor]).toEqual([['Concepto 0', 'Concepto 1'], ['Concepto 2'], null]);
  expect(names((await call(items.GET, { query: `?category_id=${one}` })).body)).toEqual(['Concepto 0', 'Concepto 2']);
});

test('a line leaves only when nothing uses it', async () => {
  const line = await addCategory('Acabados');
  const { id } = await addItem(line);
  expect((await call(category.DELETE, { line, query: '?version=1' })).body.error.code).toBe('INVALID_TRANSITION');
  expect([(await call(item.DELETE, { line: id })).status, (await call(item.DELETE, { line: id, query: '?version=9' })).status]).toEqual([422, 409]);
  expect([(await call(item.DELETE, { line: id, query: '?version=1' })).status, (await call(category.DELETE, { line, query: '?version=1' })).status]).toEqual([204, 204]);
  expect((await call(categories.GET)).body).toEqual({ budget_cents: 0, data: [] });
  const { rows } = await company.run((tx) => tx.execute(sql`select operation from change_log where entity_id in (${line}, ${id}) and operation = 'delete'`));
  expect(rows).toEqual([{ operation: 'delete' }, { operation: 'delete' }]);
});

test('says what is wrong with each field', async () => {
  const line = await addCategory('Muros');
  const [, same] = await Promise.all([addCategory('Losas'), call(categories.POST, { body: { id: randomUUID(), name: ' MUROS ' } })]);
  expect(same.body.error.fields).toEqual({ name: 'Esta obra ya tiene una partida con ese nombre.' });
  for (const [wrong, field] of [[{ quantity: '0' }, 'quantity'], [{ unit_cost_cents: -1 }, 'unit_cost_cents'], [{ unit_price_cents: 1.5 }, 'unit_price_cents'], [{ budget_category_id: randomUUID() }, 'budget_category_id'], [{ quantity: '99999999', unit_cost_cents: 1_000_000_000 }, 'quantity']] as const) {
    const { status, body } = await call(items.POST, { body: { id: randomUUID(), ...concept(line, wrong) } });
    expect([status, Object.keys(body.error.fields)]).toEqual([422, [field]]);
  }
});

test('each role sees and changes what it should', async () => {
  const line = await addCategory('Muros');
  const { id } = await addItem(line);
  await as('resident');
  expect((await call(categories.GET)).body).toEqual({ data: [{ id: line, version: 1, name: 'Muros', items: 1 }] });
  expect((await call(items.GET)).body.data).toEqual([{ id, version: 1, budget_category_id: line, name: 'Concreto', unit: 'm³', quantity: '2.5' }]);
  expect((await (await audit(new Request('https://app.test/'))).json()).data).toEqual([]); // the activity keeps amounts
  const body = { id: randomUUID(), name: 'Otra' };
  for (const role of ['resident', 'accountant'] as const) {
    await as(role);
    expect([role, (await call(categories.POST, { body })).status, (await call(item.DELETE, { line: id, query: '?version=1' })).status]).toEqual([role, 403, 403]);
  }
  await as('manager', []);
  for (const handler of [categories.GET, items.GET, item.DELETE]) expect((await call(handler, { line: id, query: '' })).status).toBe(404);
  // In a project of this manager, the lines of another one do not exist.
  const other = randomUUID();
  await company.run((tx) => tx.execute(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${other}, organization_id, 'user', client_id, 'Otra', 'Puebla', 100, 0.16, '2026-01-05', 30 from projects where id = ${company.project}`));
  await as('manager', [other]);
  expect((await call(item.PATCH, { line: id, body: { version: 1, ...concept(line) }, project: other })).status).toBe(404);
  expect([(await call(item.DELETE, { line: id, query: '?version=1', project: other })).status, (await call(categories.POST, { body, project: other })).status]).toEqual([404, 201]);
  await as('admin', [], await createCompany(db));
  expect((await call(categories.GET)).status).toBe(404);
});
