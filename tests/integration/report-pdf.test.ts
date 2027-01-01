import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import sharp from 'sharp';
import { extractImages, extractText, getDocumentProxy } from 'unpdf';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { POST as PAY } from '@/app/api/receivables/[id]/payments/route';
import { POST } from '@/app/api/reports/route';
import { fileServices } from '@/core/files/application/files';
import { makeReport } from '@/core/finance/application/report-pdf';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import type { Tasks } from '@/db/tasks';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';
import { startStorage } from './storage';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let files: Awaited<ReturnType<typeof startStorage>>;
let company: Awaited<ReturnType<typeof createCompany>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  files = await startStorage();
  for (const [name, value] of Object.entries({ DATABASE_URL: url, ...files.variables })) vi.stubEnv(name, value);
});
beforeEach(async () => { company = await createCompany(db); await as('admin'); });
afterAll(async () => { await db.$client.end(); files?.stop(); });

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const ask = async (body: unknown) => { const answer = await POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) })); return { status: answer.status, body: await answer.json() }; };
const imagesOf = async (place: string) => (await extractImages(await getDocumentProxy(new Uint8Array(await (await fetch(place)).arrayBuffer())), 1)).length;
const textOf = async (place: string) => (await extractText(new Uint8Array(await (await fetch(place)).arrayBuffer()), { mergePages: true })).text;
/** Asks, lets the server draw it, and reads what it says. */
const read = async (body: unknown) => textOf(await draw(body));
async function draw(body: unknown): Promise<string> {
  expect((await ask(body)).status).toBe(202);
  const jobs = await run(sql`select data from pgboss.job where name = 'report.pdf' and data ->> 'organizationId' = ${company.id} order by created_on desc limit 1`);
  await makeReport(jobs[0]!.data as Tasks['report.pdf']);
  const ready = await ask(body);
  expect(ready).toMatchObject({ status: 200, body: { status: 'ready' } });
  return ready.body.url;
}
const movement = (type: string, category: string, cents: number, project: string | null = company.project) => run(sql`
  insert into transactions (id, organization_id, created_by, type, folio, project_id, category, description, occurred_on, subtotal_cents, tax_cents, total_cents, payment_method, has_invoice, status)
  values (${randomUUID()}, ${company.id}, 'user', ${type}, ${randomUUID()}, ${project}, ${category}, 'Movimiento', '2026-01-18', ${cents}, 0, ${cents}, 'transfer', false, 'approved')`);
const january = { kind: 'flow', from: '2026-01-01', to: '2026-01-31' };

test('the flow of a month, by category and with the warning of the advances', async () => {
  await movement('income', 'estimate', 285_000_00);
  await movement('income', 'advance', 200_000_00);
  await movement('expense', 'materials', 165_000_00);
  await movement('expense', 'labor', 147_000_00);
  const text = await read(january);
  for (const part of ['Flujo de enero 2026', 'Todas las obras', 'Cobrado $485,000.00', 'Gastado -$312,000.00', 'Anticipo $200,000.00 41 %', 'Materiales $165,000.00 53 %', 'Mano de obra $147,000.00 47 %', 'El flujo no es utilidad: incluye $200,000.00 de anticipos', 'Flujo $173,000.00']) expect(text).toContain(part);
  await movement('expense', 'transport', 1_000_00);
  expect((await ask(january)).status).toBe(202); // it is another report now
});

test('a manager gets the money of their projects, and an empty period is a report too', async () => {
  await movement('income', 'other', 900_00, null);
  await movement('income', 'other', 100_00);
  await as('manager');
  expect(await read(january)).toContain('Cobrado $100.00');
  const text = await read({ ...january, project_id: company.project, from: '2025-01-01', to: '2025-12-31' });
  for (const part of ['Flujo de 2025', 'Casa de prueba', 'Gastado $0.00', 'Flujo $0.00']) expect(text).toContain(part);
  expect(text).not.toContain('Qué se cobró');
});

test('wrong data, a project out of reach and a resident get no report', async () => {
  for (const wrong of [{}, { kind: 'otro' }, { ...january, to: '2025-01-01' }, { ...january, extra: 1 }]) expect((await ask(wrong)).status).toBe(422);
  await as('manager', []);
  expect((await ask({ ...january, project_id: company.project })).status).toBe(404);
  await as('resident');
  expect((await ask(january)).status).toBe(403);
  expect(await run(sql`select 1 from pgboss.job where name = 'report.pdf' and data ->> 'organizationId' = ${company.id}`)).toEqual([]);
});

test('a project without a budget prints no estimated profit', async () => {
  const text = await read({ kind: 'project', project_id: company.project, with_costs: true });
  expect(text).toContain('Utilidad estimada Sin presupuesto');
  expect(text).not.toContain('cargas sociales');
});

describe('of a project and of a client', () => {
  let item = '';
  beforeEach(async () => {
    const [done, half, estimate] = [randomUUID(), randomUUID(), randomUUID()];
    item = randomUUID();
    const other = randomUUID();
    await run(sql`update projects set contract_cents = 100000000 where id = ${company.project}`);
    await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${done}, ${company.id}, 'user', ${company.project}, 'Preliminares'), (${half}, ${company.id}, 'user', ${company.project}, 'Cimentación'), (${randomUUID()}, ${company.id}, 'user', ${company.project}, 'Acabados')`);
    await run(sql`insert into budget_items (id, organization_id, created_by, project_id, budget_category_id, name, unit, quantity, unit_cost_cents, unit_price_cents, total_cost_cents, total_price_cents)
      values (${other}, ${company.id}, 'user', ${company.project}, ${done}, 'Trazo', 'm²', 10, 100, 1000, 1000, 10000), (${item}, ${company.id}, 'user', ${company.project}, ${half}, 'Zapatas', 'm³', 90, 777, 1000, 69930, 90000)`);
    await run(sql`insert into estimates (id, organization_id, created_by, project_id, folio, issue_date, due_date, subtotal_cents, tax_rate, total_cents, status) values (${estimate}, ${company.id}, 'user', ${company.project}, 'EST-2026-001', '2026-01-20', '2026-01-27', 38900, 0, 38900, 'draft')`);
    await run(sql`insert into estimate_items (id, organization_id, created_by, estimate_id, budget_item_id, quantity, unit_price_cents, total_cents) values (${randomUUID()}, ${company.id}, 'user', ${estimate}, ${other}, 10, 1000, 10000), (${randomUUID()}, ${company.id}, 'user', ${estimate}, ${item}, 28.9, 1000, 28900)`);
    await run(sql`update estimates set status = 'approved' where id = ${estimate}`);
    await movement('income', 'advance', 500_000_00);
  });
  const project = (more = {}) => ({ kind: 'project', project_id: company.project, ...more });
  const client = async () => ({ kind: 'client', client_id: (await run(sql`select client_id from projects where id = ${company.project}`))[0]!.client_id });

  test('a project says how it goes, without money unless it is asked for', async () => {
    const text = await read(project({ note: 'Se terminó la cimentación.' }));
    for (const part of ['Reporte de avance', 'Casa de prueba', 'Preliminares Terminada', 'Cimentación En proceso', 'Acabados Por iniciar', 'Avance ejecutado: 38 %', 'Se terminó la cimentación.']) expect(text).toContain(part);
    expect(text).not.toMatch(/\$|Cobrado|Utilidad|uso interno/);
    const collected = await read(project({ with_collected: true }));
    for (const part of ['Contrato $1,160,000.00', 'Cobrado $500,000.00', 'Cobrado del contrato: 43 %']) expect(collected).toContain(part);
    expect(collected).not.toMatch(/Utilidad|Presupuesto|uso interno/);
    const active = (await read(project({ with_costs: true }))).replaceAll('\n', ' ');
    for (const part of ['Solo para uso interno', 'Presupuesto $709.30', 'Utilidad estimada $999,290.70', 'La utilidad no incluye cargas sociales: IMSS, Infonavit, impuesto sobre nómina, aguinaldo y vacaciones. La real es menor.']) expect(active).toContain(part);
    await run(sql`update projects set status = 'cancelled' where id = ${company.project}`);
    expect(await read(project({ with_collected: true, note: 'Cancelada' }))).toContain('Cobrado $500,000.00');
    const inside = await read(project({ with_costs: true, note: 'Cancelada' }));
    for (const part of ['Solo para uso interno', 'Cobrado $500,000.00', 'Gastado $0.00', 'Por cobrar $0.00', 'Por pagar $0.00']) expect(inside).toContain(part);
    expect(inside).not.toContain('Utilidad');
  });

  test('the report has the two latest photos of the project, only for who can see them', async () => {
    expect(await imagesOf(await draw(project()))).toBe(0);
    for (const day of [18, 19, 20]) {
      const [id, bytes] = [randomUUID(), await sharp({ create: { width: 60, height: 40, channels: 3, background: { r: day * 10, g: 90, b: 0 } } }).jpeg().toBuffer()];
      const key = `files/${company.id}/${id}`;
      await fileServices().storage.write(key, bytes, 'image/jpeg');
      await run(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, sha256, width, height, status, captured_at)
        values (${id}, ${company.id}, 'user', ${key}, 'obra.jpg', 'image/jpeg', ${bytes.length}, ${'a'.repeat(64)}, 60, 40, 'ready', ${`2026-01-${day}T16:00:00Z`})`);
      await run(sql`insert into file_links (id, organization_id, created_by, file_id, entity_type, entity_id) values (${randomUUID()}, ${company.id}, 'user', ${id}, 'project', ${company.project})`);
    }
    expect(await imagesOf(await draw(project()))).toBe(2);
    await as('resident');
    expect(await imagesOf(await draw(project({ note: 'Del residente' })))).toBe(2);
    await as('accountant');
    expect(await imagesOf(await draw(project({ note: 'Del contador' })))).toBe(0);
  });

  test('a client gets what was agreed and paid, and never a cost or a profit', async () => {
    const text = await read(await client());
    for (const part of ['Estado de cuenta', 'Cliente ficticio', 'Casa de prueba $1,160,000.00 $500,000.00', 'Movimiento 18 ene 2026 $500,000.00', 'Por pagar $0.00']) expect(text).toContain(part);
    expect(text).not.toMatch(/costo|utilidad|presupuesto|709\.30|retenido/i);
    expect((await ask({ ...(await client()), with_costs: true })).status).toBe(422);
  });

  test('what the client withheld has its own line, so the statement adds up', async () => {
    const [id, paid] = [randomUUID(), randomUUID()];
    await run(sql`insert into receivables (id, organization_id, created_by, client_id, debtor_name, project_id, source_type, description, due_date, subtotal_cents, tax_cents, total_cents) select ${id}, organization_id, 'user', client_id, 'Cliente', id, 'advance', 'Anticipo', '2026-01-05', 1000000, 160000, 1160000 from projects where id = ${company.project}`);
    expect((await PAY(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: paid, amount_cents: 11_475_00, withheld_cents: 125_00, paid_on: '2026-01-19', payment_method: 'transfer' }) }), { params: Promise.resolve({ id }) })).status).toBe(201);
    const text = await read(await client());
    for (const part of ['Casa de prueba $1,160,000.00 $511,475.00 $125.00', '19 ene 2026 $11,475.00', 'Cobrado $511,475.00', 'ISR retenido $125.00', 'Por pagar $0.00']) expect(text).toContain(part);
    expect(await read(project({ with_collected: true }))).toMatch(/Cobrado \$511,475\.00\s+ISR retenido \$125\.00/);
    await run(sql`update projects set contract_cents = 44103448 where id = ${company.project}`); // with VAT, exactly what was settled
    expect(await read(project({ with_collected: true }))).toContain('Cobrado del contrato: 100 %');
  });

  test('what was paid in a cancelled project is said apart, and does not count as paid of the rest', async () => {
    const old = randomUUID();
    await run(sql`insert into projects select (jsonb_populate_record(p, jsonb_build_object('id', ${old}::text, 'name', 'Barda', 'quote_id', null))).* from projects p where id = ${company.project}`);
    await movement('income', 'advance', 30_000_00, old);
    await run(sql`update projects set status = 'cancelled' where id = ${old}`);
    const text = await read(await client());
    for (const part of ['Movimiento · obra cancelada 18 ene 2026 $30,000.00', 'Contratado $1,160,000.00', 'Cobrado $500,000.00']) expect(text).toContain(part);
    expect(text).not.toContain('Barda');
  });

  test('an exempt project never says that its money has VAT, and a general one still does', async () => {
    const asks = async (note: string) => [await read(project({ with_collected: true, note })), await read({ ...(await client()), note }), await read({ ...january, project_id: company.project })];
    const general = await asks('General');
    for (const [index, part] of ['Cobros con IVA', 'Importe con IVA', 'Importe con IVA'].entries()) expect(general[index]).toContain(part);
    await run(sql`update projects set tax_kind = 'exempt', tax_rate = 0, name = 'Casa exenta' where id = ${company.project}`);
    const [progress, statement, flow] = await asks('Exenta');
    for (const text of [progress, statement, flow]) expect(text).not.toMatch(/con IVA/);
    expect(progress).toContain('Contrato $1,000,000.00');
    expect(progress).toContain('Exento de IVA');
    expect(statement).toContain('Las obras exentas no llevan IVA.');
    await run(sql`update projects set status = 'cancelled' where id = ${company.project}`);
    const result = await read(project({ with_costs: true, note: 'Exenta' }));
    expect(result).toContain('Lo que cobras de esta obra es exento de IVA.');
    expect(result).not.toContain('con IVA');
  });

  test('a client without projects has a statement too', async () => {
    const id = randomUUID();
    await run(sql`insert into clients (id, organization_id, created_by, name, contact_name, phone) values (${id}, ${company.id}, 'user', 'Cliente nuevo', 'Contacto', '7715550199')`);
    const text = await read({ kind: 'client', client_id: id });
    for (const part of ['Cliente nuevo', 'Contratado $0.00', 'Por pagar $0.00']) expect(text).toContain(part);
  });

  test('a manager who does not run all the projects of the client sends a statement that says so', async () => {
    await as('manager');
    const partial = 'No incluye todas las obras ni cuentas de este cliente.';
    expect(await read(await client())).not.toContain(partial);
    await run(sql`insert into projects select (jsonb_populate_record(p, jsonb_build_object('id', ${randomUUID()}::text, 'name', 'Barda', 'quote_id', null))).* from projects p where id = ${company.project}`);
    const text = await read({ ...(await client()), note: 'Gracias.' });
    expect(text).toContain(partial);
    expect(text).not.toContain('Barda');
  });

  test('each role asks only for what it can see', async () => {
    await as('resident');
    expect([(await ask(project())).status, (await ask(project({ with_collected: true }))).status, (await ask(project({ with_costs: true }))).status, (await ask(await client())).status]).toEqual([202, 403, 403, 403]);
    await as('manager', []);
    expect([(await ask(project())).status, (await ask(await client())).status]).toEqual([404, 404]);
    await as('admin');
    expect([(await ask(project({ note: 'x'.repeat(1001) }))).status, (await ask({ kind: 'client', client_id: randomUUID() })).status]).toEqual([422, 404]);
  });
});
