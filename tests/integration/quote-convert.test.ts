import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { PATCH } from '@/app/api/projects/[id]/budget-items/[lineId]/route';
import { POST as convert } from '@/app/api/quotes/[id]/convert/route';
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
  await run(sql`insert into clients (id, organization_id, created_by, name, contact_name, phone) values (${client}, ${company.id}, 'user', 'Familia García', 'Ana', '7710000000')`);
  await as('admin');
});
afterAll(() => db.$client.end());

const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query));
const as = async (role: Role, where = company) => {
  const session = await signIn(where, role);
  vi.mocked(currentIdentity).mockResolvedValue(session);
  return (await where.run((tx) => tx.execute(sql`select id from team_members where user_id = ${session.userId}`))).rows[0]!.id as string;
};
const line = (name: string, category: string | null, quantity: string, unit_cost_cents: number) => ({ id: randomUUID(), concept_id: null, name, category, unit: 'm²', quantity, unit_cost_cents });
/** The quote of $531,250.00 of the calculation guide. */
const guide = () => [line('Cimentación', 'Estructura', '25', 280_800), line('Muro', 'Estructura', '240', 42_000), line('Losa', 'Estructura', '120', 115_000), line('Instalaciones', null, '2', 2_800_000), line('Acabados', 'Acabados', '120', 50_000)];
async function accepted(changes = {}) {
  const id = randomUUID();
  const body = { id, client_id: client, project_name: 'Casa García', advance_rate: '0.5', markup_rate: '0.25', payment_terms: 'Mitad y mitad', items: guide(), ...changes };
  expect((await POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) }))).status).toBe(201);
  await run(sql`update quotes set status = 'accepted', folio = ${id} where id = ${id}`);
  return id;
}
const work = { location: 'Pachuca, Hidalgo', start_date: '2026-02-09', execution_days: 60 };
const turn = async (id: string, body: unknown = work) => {
  const answer = await convert(new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
  return { status: answer.status, body: await answer.json() };
};

test('an accepted quote becomes a project with its budget and its advance', async () => {
  const other = await as('resident');
  const me = await as('manager');
  const id = await accepted();
  const { status, body } = await turn(id, { ...work, name: 'Casa del lago', members: [other, other] });
  expect([status, body]).toEqual([201, {
    id: expect.any(String), version: 1, status: 'active', client_id: client, quote_id: id, name: 'Casa del lago', contract_cents: 53_125_000, rounding_cents: 0, tax_kind: 'general', tax_rate: '0.16', advance_rate: '0.5', payment_terms: 'Mitad y mitad', ...work,
  }]);
  const people = await run(sql`select team_member_id as id from project_members where project_id = ${body.id}`);
  expect(people.rows.map((row) => row.id).sort()).toEqual([me, other].sort());
  const budget = await run(sql`
    select c.name as category, c.position as place, i.name, i.total_cost_cents::int as cost, i.total_price_cents::int as price
    from budget_items i join budget_categories c on c.id = i.budget_category_id where i.project_id = ${body.id} order by i.position`);
  expect(budget.rows).toEqual([
    { category: 'Estructura', place: 0, name: 'Cimentación', cost: 7_020_000, price: 8_775_000 }, { category: 'Estructura', place: 0, name: 'Muro', cost: 10_080_000, price: 12_600_000 },
    { category: 'Estructura', place: 0, name: 'Losa', cost: 13_800_000, price: 17_250_000 }, { category: 'General', place: 1, name: 'Instalaciones', cost: 5_600_000, price: 7_000_000 },
    { category: 'Acabados', place: 2, name: 'Acabados', cost: 6_000_000, price: 7_500_000 },
  ]);
  const accounts = await run(sql`
    select client_id, debtor_name, source_type, source_id, description, due_date::text as due_date, subtotal_cents::int as subtotal, tax_cents::int as tax, total_cents::int as total, status from receivables where project_id = ${body.id}`);
  expect(accounts.rows).toEqual([{ client_id: client, debtor_name: 'Familia García', source_type: 'advance', source_id: null, description: 'Anticipo de Casa del lago', due_date: '2026-02-09', subtotal: 26_562_500, tax: 4_250_000, total: 30_812_500, status: 'open' }]);
  const activity = await run(sql`select action, project_id from audit_log where project_id = ${body.id} order by created_at, action desc`);
  expect(activity.rows).toEqual([{ action: 'project.create', project_id: body.id }, { action: 'income.create', project_id: body.id }]);
});

test('an exempt quote becomes an exempt project: no VAT in its advance, and the VAT of the materials in its budget', async () => {
  const id = await accepted({ tax_kind: 'exempt', material_share: '0.6' });
  const { status, body } = await turn(id);
  expect([status, body]).toMatchObject([201, { tax_kind: 'exempt', tax_rate: '0', contract_cents: 58_225_000 }]);
  const accounts = await run(sql`select subtotal_cents::int as subtotal, tax_cents::int as tax, total_cents::int as total from receivables where project_id = ${body.id}`);
  expect(accounts.rows).toEqual([{ subtotal: 29_112_500, tax: 0, total: 29_112_500 }]);
  const budget = await run(sql`select sum(total_cost_cents)::int as cost, sum(total_price_cents)::int as price from budget_items where project_id = ${body.id}`);
  expect(budget.rows).toEqual([{ cost: 46_580_000, price: 58_225_000 }]);
});

test('the budget of an exempt project costs the same as its quote to the cent, also after renaming a concept', async () => {
  const one = guide()[0]!;
  const of = (quantity: string, unit_cost_cents: number) => ({ ...one, id: randomUUID(), quantity, unit_cost_cents });
  const id = await accepted({ tax_kind: 'exempt', material_share: '0.6', items: [of('1', 100), of('1', 100), of('1000', 12_555)] });
  const project = (await turn(id)).body.id;
  const costs = async () => (await run(sql`select (select sum(total_cost_cents)::int from budget_items where project_id = ${project}) as budget, (select cost_cents::int from quotes where id = ${id}) as quote`)).rows[0]!;
  expect(await costs()).toEqual({ budget: 13_760_499, quote: 13_760_499 });
  const { version, budget_category_id, unit, quantity, unit_cost_cents, unit_price_cents, id: item } = (await run(sql`select id, version, budget_category_id, unit, trim_scale(quantity)::text as quantity, unit_cost_cents::int as unit_cost_cents, unit_price_cents::int as unit_price_cents from budget_items where project_id = ${project} and quantity = 1000`)).rows[0]!;
  const changed = await PATCH(new Request('https://app.test/', { method: 'PATCH', body: JSON.stringify({ version, budget_category_id, name: 'Otro nombre', unit, quantity, unit_cost_cents, unit_price_cents }) }), { params: Promise.resolve({ id: project, lineId: item as string }) });
  expect(await changed.json()).toMatchObject({ name: 'Otro nombre', total_cost_cents: 13_760_280 });
});

test('two people converting at once get one project, and asking again too', async () => {
  const id = await accepted();
  const answers = await Promise.all([turn(id), turn(id, { ...work, location: 'Otra' }), turn(id)]);
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 200, 201]);
  expect(new Set(answers.map(({ body }) => body.id)).size).toBe(1);
  expect((await turn(id)).status).toBe(200);
  const { rows } = await run(sql`select (select count(*)::int from projects where quote_id = ${id}) as projects, (select count(*)::int from receivables where source_type = 'advance') as advances`);
  expect(rows).toEqual([{ projects: 1, advances: 1 }]);
});

test('a manager who is not in the project does not read it by converting again', async () => {
  const id = await accepted();
  await turn(id);
  await as('manager');
  const { status, body } = await turn(id);
  expect([status, body.error.code]).toEqual([403, 'FORBIDDEN']);
  expect(JSON.stringify(body)).not.toMatch(/Pachuca|contract/);
  const own = await accepted();
  expect([(await turn(own)).status, (await turn(own)).status]).toEqual([201, 200]);
});

test('without an advance there is no account, and the name comes from the quote', async () => {
  const { status, body } = await turn(await accepted({ advance_rate: '0' }));
  expect([status, body.name]).toEqual([201, 'Casa García']);
  expect((await run(sql`select 1 from receivables`)).rows).toEqual([]);
});

test('only an accepted quote with an amount converts', async () => {
  const id = await accepted();
  for (const status of ['sent', 'rejected', 'expired', 'cancelled', 'draft']) {
    await run(sql`update quotes set status = ${status} where id = ${id}`);
    expect([status, (await turn(id)).body.error.code]).toEqual([status, 'INVALID_TRANSITION']);
  }
  expect((await turn(await accepted({ items: [line('Regalo', null, '1', 0)] }))).body.error.message).toBe('Una cotización sin importe no se puede convertir en obra.');
});

test('an archived client gets no new project until somebody restores them', async () => {
  const id = await accepted();
  await run(sql`update clients set archived_at = now() where id = ${client}`);
  const { status, body } = await turn(id);
  expect([status, body.error]).toEqual([409, expect.objectContaining({ code: 'INVALID_TRANSITION', message: 'Este cliente está archivado. Restáuralo para crear la obra.' })]);
  expect((await run(sql`select 1 from projects where quote_id = ${id} union all select 1 from receivables where source_type = 'advance'`)).rows).toEqual([]);
  await run(sql`update clients set archived_at = null where id = ${client}`);
  expect((await turn(id)).status).toBe(201);
  // Asking again answers the project that already exists, whatever happened to the client later.
  await run(sql`update clients set archived_at = now() where id = ${client}`);
  expect((await turn(id)).status).toBe(200);
});

test('explains what is missing and saves nothing', async () => {
  const id = await accepted({ project_name: 'Ab' });
  expect((await turn(id, { execution_days: 0, start_date: '2026-02-30', location: '' })).body.error).toMatchObject({
    code: 'VALIDATION_FAILED', fields: { location: 'Escribe al menos 2 letras.', start_date: 'Elige la fecha de inicio.', execution_days: 'Escribe de 1 a 730 días.' },
  });
  expect((await turn(id, { ...work, start_date: '0000-03-01' })).body.error.fields).toEqual({ start_date: 'Revisa el año.' });
  const stranger = await as('admin', await createCompany(db));
  const gone = await as('resident');
  await run(sql`update team_members set status = 'revoked' where id = ${gone}`);
  await as('admin');
  for (const member of [stranger, gone]) {
    expect((await turn(id, { ...work, members: [member] })).body.error.fields).toEqual({ name: 'Escribe al menos 3 letras.', members: 'Una de las personas ya no está en tu equipo.' });
  }
  expect((await run(sql`select 1 from projects where quote_id = ${id}`)).rows).toEqual([]);
});

test('admin and manager convert; the others and another company do not', async () => {
  const id = await accepted();
  for (const role of ['accountant', 'resident'] as const) {
    await as(role);
    expect([role, (await turn(id)).status]).toEqual([role, 403]);
  }
  await as('admin', await createCompany(db));
  expect((await turn(id)).status).toBe(404);
});
