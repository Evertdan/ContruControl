import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST } from '@/app/api/projects/[id]/budget-items/import/route';
import { GET } from '@/app/api/projects/[id]/budget-items/route';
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

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const on = () => ({ params: Promise.resolve({ id: company.project }) });
const upload = async (body: string | Uint8Array, query = '') => {
  const answer = await POST(new Request(`https://app.test/${query}`, { method: 'POST', body: body as BodyInit }), on());
  return { status: answer.status, body: await answer.json() };
};
const saved = async () => (await (await GET(new Request('https://app.test/'), on())).json()).data;
const lineNames = async () => (await company.run((tx) => tx.execute(sql`select name from budget_categories order by created_at, position`))).rows.map(({ name }) => name);
const titles = 'Partida,Concepto,Unidad,Cantidad,Costo,Precio';

test('the sample file fills the budget once, in its order', async () => {
  const file = await readFile('public/plantillas/presupuesto.csv');
  const checked = { rows: 3, valid: 3, imported: 0, new_categories: ['Cimentación', 'Albañilería', 'Estructura'], cost_cents: 30_880_000, problems: [] };
  expect(await upload(file, '?dry_run=true')).toEqual({ status: 200, body: checked });
  expect(await lineNames()).toEqual([]);
  expect((await upload(file)).body).toEqual({ ...checked, imported: 3 });
  expect(await lineNames()).toEqual(checked.new_categories);
  const items = await saved();
  expect(items.map(({ name }: { name: string }) => name)).toEqual(['Zapata corrida', 'Muro de block 15 cm', 'Losa maciza 12 cm']);
  expect(items[2]).toMatchObject({ unit: 'm²', quantity: '120', unit_cost_cents: 115_000, unit_price_cents: 143_750, total_cost_cents: 13_800_000, total_price_cents: 17_250_000 });
  const again = (await upload(file)).body;
  expect([again.imported, again.problems.map(({ problem }: { problem: string }) => problem)]).toEqual([0, ['Ya existe', 'Ya existe', 'Ya existe']]);
  const { rows } = await company.run((tx) => tx.execute(sql`select summary, project_id from audit_log`));
  expect(rows).toEqual([{ summary: 'Importó 3 conceptos al presupuesto.', project_id: company.project }]);
});

test('uses the categories that the project has and explains each wrong row', async () => {
  await company.run((tx) => tx.execute(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${randomUUID()}, ${company.id}, 'user', ${company.project}, 'Muros')`));
  const { body } = await upload([titles, ' MUROS ,Castillo,m,"1,200.5",10,12', 'muros,CASTILLO,m,1,10,12', 'Losas,Castillo,m,1,10,12', 'Muros,Dala,m,0,10,12', 'Muros,Dala,m,1,x,12', 'Muros,Dala,m,1,10,x', 'Muros,Dala,m,1,10,', 'Muros,Dala,m,99999999,999999999,1', ',Dala,m,1,10,12'].join('\n'));
  expect(body).toEqual({
    rows: 9, valid: 2, imported: 2, new_categories: ['Losas'], cost_cents: 1_201_500,
    problems: [
      { row: 3, name: 'CASTILLO', problem: 'Repetido en el archivo' }, { row: 5, name: 'Dala', problem: 'Escribe una cantidad mayor a cero.' }, { row: 6, name: 'Dala', problem: 'Costo no válido' },
      { row: 7, name: 'Dala', problem: 'Precio no válido' }, { row: 8, name: 'Dala', problem: 'Sin precio' }, { row: 9, name: 'Dala', problem: 'Importe demasiado grande' }, { row: 10, name: 'Dala', problem: 'Sin partida' },
    ],
  });
  expect((await lineNames()).sort()).toEqual(['Losas', 'Muros']);
});

test('a decimal comma is read, and a quantity that cannot be read is a wrong row', async () => {
  const quantities = ['0,125', '2,5', '1,250', '012,500', '1,2,3', '12,5000'];
  const { body } = await upload([titles, ...quantities.map((quantity, i) => `Muros,Dala ${i},m,"${quantity}",10,12`), 'Muros,Losa,m,1,"0,125",12'].join('\n'));
  expect((await saved()).map(({ quantity }: { quantity: string }) => quantity)).toEqual(['0.125', '2.5', '1250']);
  expect(body.problems.map(({ row }: { row: number }) => row)).toEqual([5, 6, 7, 8]);
});

test('a project has up to 200 categories', async () => {
  const { body } = await upload([titles, ...Array.from({ length: 201 }, (_, i) => `Partida ${i},Castillo,m,1,10,12`), 'Partida 0,Dala,m,1,10,12'].join('\n'));
  expect([body.imported, body.new_categories.length, body.problems]).toEqual([201, 200, [{ row: 202, name: 'Castillo', problem: 'Una obra puede tener hasta 200 partidas' }]]);
});

test('two people importing the same file do not duplicate it', async () => {
  const file = `${titles}\nMuros,Castillo,m,1,10,12`;
  const answers = await Promise.all([upload(file), upload(file)]);
  expect(answers.map(({ body }) => body.imported).sort()).toEqual([0, 1]);
  expect(await saved()).toHaveLength(1);
});

test('only for who can change this budget', async () => {
  for (const role of ['resident', 'accountant'] as const) {
    await as(role);
    expect([role, (await upload(titles)).status]).toEqual([role, 403]);
  }
  await as('manager', []);
  expect((await upload(titles)).status).toBe(404);
  await as('manager');
  expect([(await upload(titles)).body.error.message, (await upload(titles, '?dry_run=1')).status]).toEqual(['El archivo no tiene conceptos.', 422]);
});
