import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import sharp from 'sharp';
import { extractImages, extractText } from 'unpdf';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as OPEN } from '@/app/api/files/[id]/route';
import { POST as UPLOAD } from '@/app/api/files/route';
import { GET as PDF } from '@/app/api/payroll-items/[id]/pdf/route';
import { GET as READ } from '@/app/api/payroll-items/[id]/route';
import { POST as SIGN } from '@/app/api/payroll-items/[id]/sign/route';
import { POST as CANCEL } from '@/app/api/payroll-periods/[id]/cancel/route';
import { POST as CLOSE } from '@/app/api/payroll-periods/[id]/close/route';
import { POST } from '@/app/api/payroll-periods/route';
import { makeReceiptPdf } from '@/core/people/application/receipt-pdf';
import { receiptLines } from '@/core/people/domain/receipt';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { addLines, receiptDays } from '@/db/payroll';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, reason, signIn } from './fixtures';
import { startStorage } from './storage';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let files: Awaited<ReturnType<typeof startStorage>>;
let company: Awaited<ReturnType<typeof createCompany>>;
let [jose, miguel, other] = ['', '', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  files = await startStorage();
  for (const [name, value] of Object.entries({ DATABASE_URL: url, ...files.variables })) vi.stubEnv(name, value);
});
beforeEach(async () => {
  company = await createCompany(db);
  [jose, miguel, other] = [randomUUID(), randomUUID(), randomUUID()];
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${other}, organization_id, 'user', client_id, 'Otra obra', 'Puebla', 100, 0.16, '2026-01-05', 30 from projects where id = ${company.project}`);
  for (const [id, name, wage] of [[jose, 'José', 40_000], [miguel, 'Miguel', 35_000]]) {
    await run(sql`insert into employees (id, organization_id, created_by, name, kind, category, daily_wage_cents) values (${id}, ${company.id}, 'user', ${name}, 'site', 'Albañil', ${wage})`);
    await run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id, created_at) values (${randomUUID()}, ${company.id}, 'user', ${id}, ${company.project}, '2026-01-05T18:00:00Z')`);
  }
  await work(jose, '2026-01-13', { overtime: '1.5' });
  await work(jose, '2026-01-14', { fraction: '0.5' });
  for (const day of ['2026-01-13', '2026-01-14']) await work(miguel, day);
  await as('accountant');
});
afterAll(async () => { files?.stop(); await db.$client.end(); });

let user = '';
const as = async (role: Role, projects: string[] = []) => { const session = await signIn(company, role, projects); user = session.userId; vi.mocked(currentIdentity).mockResolvedValue(session); };
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const send = (body: unknown, method = 'POST') => new Request('https://app.test/', { method, body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const open = (more = {}) => answerOf(POST(send({ id: randomUUID(), project_id: company.project, starts_on: '2026-01-13', ends_on: '2026-01-14', ...more })));
const read = (id: string) => answerOf(READ(new Request('https://app.test/'), at(id)));
type Day = { project?: string; fraction?: string; wage?: number; overtime?: string };
const work = (employee: string, day: string, { project = company.project, fraction = '1', wage = employee === jose ? 40_000 : 35_000, overtime = '0' }: Day = {}) =>
  run(sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, daily_wage_cents, overtime_hours, overtime_rate_cents) values (${randomUUID()}, ${company.id}, 'user', ${employee}, ${project}, ${day}, ${fraction}::numeric, ${wage}, ${overtime}::numeric, 5000)`);
const close = (id: string, body: object) => answerOf(CLOSE(send({ version: 1, ...body }), at(id)));
const cancel = (id: string, version: number) => answerOf(CANCEL(send({ version }), at(id)));
const sign = (id: string, file: string) => answerOf(SIGN(send({ signature_file_id: file }), at(id)));
const openFile = async (id: string) => (await OPEN(new Request('https://app.test/'), at(id))).status;
/** What the worker drew, already uploaded by who has the phone. */
const draw = async ({ type = 'image/png', status = 'ready', by = user } = {}) => {
  const id = randomUUID();
  await run(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, sha256, status) values (${id}, ${company.id}, ${by}, ${id}, 'firma.png', ${type}, 10, ${'a'.repeat(64)}, ${status})`);
  return id;
};
/** A closed period of the project, with the receipts of José and Miguel. */
const closed = async (more = {}) => { const { body } = await open(more); return (await close(body.id, { net_cents: body.net_cents })).body; };

test('the receipt shows the days, the calculation and the advances', async () => {
  await run(sql`insert into salary_advances (id, organization_id, created_by, employee_id, amount_cents, given_on) values (${randomUUID()}, ${company.id}, 'user', ${jose}, 20000, '2026-01-10')`);
  const period = await closed();
  const { status, body } = await read(period.employees[0].id);
  expect(status).toBe(200);
  expect(body).toMatchObject({
    name: 'José', category: 'Albañil', starts_on: '2026-01-13', ends_on: '2026-01-14', project_name: 'Casa de prueba', period_status: 'closed', gross_cents: 67_500, deductions_cents: 20_000, net_cents: 47_500, signed_at: null, paid_at: null, signature_file_id: null,
    days: [{ date: '2026-01-13', project_name: 'Casa de prueba', day_fraction: '1', overtime_hours: '1.5' }, { date: '2026-01-14', day_fraction: '0.5' }],
    lines: [{ kind: 'full', quantity: '1', rate_cents: 40_000, amount_cents: 40_000 }, { kind: 'half', quantity: '1', rate_cents: 40_000, amount_cents: 20_000 }, { kind: 'overtime', quantity: '1.5', rate_cents: 5_000, amount_cents: 7_500 }],
  });
});

test('the receipt says what the worker still owes of the advances', async () => {
  const advance = (employee: string, amount: number) => run(sql`insert into salary_advances (id, organization_id, created_by, employee_id, amount_cents, given_on) values (${randomUUID()}, ${company.id}, 'user', ${employee}, ${amount}, '2026-01-10')`);
  // José earns $675.00: the receipt discounts all of it, and $325.00 stay for the next one.
  await advance(jose, 100_000);
  const [{ id }, { id: without }] = (await closed()).employees;
  expect((await read(id)).body).toMatchObject({ deductions_cents: 67_500, net_cents: 0, pending_advances_cents: 32_500 });
  expect((await read(without)).body.pending_advances_cents).toBe(0);
  await as('manager', [company.project]);
  expect((await read(id)).body.pending_advances_cents).toBe(32_500);
});

test('a receipt is signed once, and then neither it nor its days change', async () => {
  const [{ id }, { id: other }] = (await closed()).employees;
  const file = await draw();
  const [one, two] = await Promise.all([sign(id, file), sign(id, file)]);
  expect([one.status, two.status]).toEqual([200, 200]);
  expect(one.body).toMatchObject({ signature_file_id: file, signed_at: expect.any(String) });
  expect(two.body).toEqual(one.body);
  expect((await sign(id, await draw())).body.error.code).toBe('INVALID_TRANSITION');
  expect(await run(sql`select summary from audit_log where entity_type = 'payroll_item'`)).toEqual([{ summary: 'Guardó la firma de José en su recibo.' }]);
  for (const change of [sql`signature_file_id = null`, sql`signed_at = null`, sql`net_cents = 1, gross_cents = 1`]) expect(await reason(run(sql`update payroll_items set ${change} where id = ${id}`))).toBe('RECEIPT_IS_FIXED');
  // Not even before it is signed: what was calculated stays.
  expect(await reason(run(sql`update payroll_items set net_cents = 1, gross_cents = 1 where id = ${other}`))).toBe('RECEIPT_IS_FIXED');
  const [{ id: late }] = (await run(sql`select id from attendance where payroll_item_id = ${other} limit 1`)) as [{ id: string }];
  for (const work of [sql`update attendance set payroll_item_id = ${id} where id = ${late}`, sql`update attendance set day_fraction = 0 where payroll_item_id = ${id}`, sql`update attendance set payroll_item_id = null where payroll_item_id = ${id}`, sql`delete from attendance where payroll_item_id = ${id}`]) expect(await reason(run(work))).toBe('RECEIPT_IS_FIXED');
});

test('only a finished drawing of who has the phone is a signature, and it is of one receipt', async () => {
  const [{ id }, { id: other }] = (await closed()).employees;
  for (const file of [randomUUID(), await draw({ status: 'pending' }), await draw({ type: 'image/jpeg' }), await draw({ by: 'someone' })]) expect((await sign(id, file)).body.error.fields).toHaveProperty('signature_file_id');
  const file = await draw();
  expect((await sign(id, file)).status).toBe(200);
  expect((await sign(other, file)).status).toBe(422);
  // The logo of the company is a drawing of the same person, and nobody signed it.
  const logo = await draw();
  await run(sql`update organizations set logo_file_id = ${logo} where id = ${company.id}`);
  expect((await sign(other, logo)).status).toBe(422);
  await expect(reason(run(sql`update payroll_items set paid_at = now() where id = ${other}`))).resolves.toContain('RECEIPT_IS_FIXED');
  expect((await read(other.toUpperCase())).status).toBe(200);
  // Nor does it reach the gallery, where the residents would see it.
  const upload = await answerOf(UPLOAD(send({ id: file, name: 'firma.png', type: 'image/png', size: 10, sha256: 'a'.repeat(64), project_id: company.project })));
  expect(upload.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
});

test('the same drawing does not sign the receipts of two periods at once', async () => {
  const items: string[] = [];
  for (const day of ['2026-01-13', '2026-01-14']) items.push((await closed({ starts_on: day, ends_on: day })).employees[0].id);
  const file = await draw();
  const answers = await Promise.all(items.map((id) => sign(id, file)));
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 422]);
});

test('who reads the payroll opens the receipt and its signature, and nobody else', async () => {
  const { id: period, employees: [{ id }, { id: other }] } = await closed();
  const [file, late] = [await draw(), await draw()];
  await sign(id, file);
  await as('manager', [company.project]);
  expect([(await read(id)).status, await openFile(file), (await sign(other, late)).status]).toEqual([200, 302, 403]);
  await as('manager', []);
  expect([(await read(id)).status, await openFile(file)]).toEqual([404, 404]);
  await as('resident', [company.project]);
  expect([(await read(id)).status, await openFile(file)]).toEqual([403, 404]);
  await as('accountant');
  expect([(await read(randomUUID())).status, (await cancel(period, 2)).body.error.code]).toEqual([404, 'INVALID_TRANSITION']);
});

test('the receipt of a cancelled period is not signed', async () => {
  const { id: period, employees: [{ id }] } = await closed();
  await cancel(period, 2);
  expect((await sign(id, await draw())).body.error.code).toBe('INVALID_TRANSITION');
  // Its days are free for another period, so it only keeps the amounts.
  expect((await read(id)).body).toMatchObject({ period_status: 'cancelled', gross_cents: 67_500, days: [], lines: [] });
});

const linesOf = (id: string) => run(sql`select kind, trim_scale(quantity)::text as quantity, rate_cents::int as rate_cents, amount_cents::int as amount_cents from payroll_item_lines where payroll_item_id = ${id} order by position`);

test('closing keeps the lines of each receipt, the same and in the same order as they were calculated', async () => {
  // Two wages in one day: their order is the one of the projects, and half cents are rounded by day.
  await run(sql`delete from attendance where employee_id = ${jose} and work_date = '2026-01-14'`);
  await work(jose, '2026-01-14', { project: other, fraction: '0.5', wage: 33_333, overtime: '0.25' });
  await work(jose, '2026-01-14', { fraction: '0.5', wage: 45_001 });
  await run(sql`update attendance set day_fraction = 0 where employee_id = ${miguel}`);
  const { body: draft } = await open({ project_id: null });
  expect(await run(sql`select 1 from payroll_item_lines`)).toEqual([]);
  const { body: period } = await close(draft.id, { net_cents: draft.net_cents });
  const [{ id, pay }, { id: absent }] = period.employees;
  const saved = await linesOf(id);
  expect(saved).toEqual([
    { kind: 'full', quantity: '1', rate_cents: 40_000, amount_cents: 40_000 }, { kind: 'half', quantity: '1', rate_cents: 45_001, amount_cents: 22_501 }, { kind: 'half', quantity: '1', rate_cents: 33_333, amount_cents: 16_667 },
    { kind: 'overtime', quantity: '1.75', rate_cents: 5_000, amount_cents: 8_750 },
  ]);
  expect(saved).toEqual(receiptLines(await company.run((tx) => receiptDays(tx, id))));
  expect((await read(id)).body.lines).toEqual(saved);
  expect(saved.reduce((total, one) => total + Number(one.amount_cents), 0)).toBe(pay.gross_cents);
  expect([await linesOf(absent), (await read(absent)).body.lines]).toEqual([[], []]);
  // Asking for the closing again does not repeat them.
  expect((await close(draft.id, { net_cents: draft.net_cents })).status).toBe(200);
  expect(await linesOf(id)).toEqual(saved);
});

test('a closed receipt and its PDF say the same after the calculation behind them changes', async () => {
  const [{ id }] = (await closed()).employees;
  const { body: before } = await read(id);
  const pdf = async () => (await PDF(new Request('https://app.test/'), at(id))).status;
  await makeReceiptPdf({ organizationId: company.id, receiptId: id });
  expect(await pdf()).toBe(200);
  await run(sql`update attendance set daily_wage_cents = 99_999, overtime_rate_cents = 88_888 where payroll_item_id = ${id}`);
  expect((await read(id)).body.lines).toEqual(before.lines);
  expect(before.lines).toHaveLength(3);
  // With another line it would be another paper, still not drawn.
  expect(await pdf()).toBe(200);
});

test('a receipt from before its lines were kept is calculated as always, and nothing is written for it', async () => {
  const [period, id] = [randomUUID(), randomUUID()];
  await run(sql`insert into payroll_periods (id, organization_id, created_by, starts_on, ends_on, status) values (${period}, ${company.id}, 'user', '2026-01-13', '2026-01-14', 'closed')`);
  await run(sql`insert into payroll_items (id, organization_id, created_by, period_id, employee_id, full_days, half_days, overtime_hours, gross_cents, net_cents) values (${id}, ${company.id}, 'user', ${period}, ${jose}, 1, 1, 1.5, 67500, 67500)`);
  await run(sql`update attendance set payroll_item_id = ${id} where employee_id = ${jose}`);
  expect((await read(id)).body.lines).toEqual([{ kind: 'full', quantity: '1', rate_cents: 40_000, amount_cents: 40_000 }, { kind: 'half', quantity: '1', rate_cents: 40_000, amount_cents: 20_000 }, { kind: 'overtime', quantity: '1.5', rate_cents: 5_000, amount_cents: 7_500 }]);
  expect(await linesOf(id)).toEqual([]);
});

test('the lines never change, also in a cancelled period, and they add up to what was earned', async () => {
  const { id: period, employees: [{ id }] } = await closed();
  const saved = await linesOf(id);
  await cancel(period, 2);
  expect(await linesOf(id)).toEqual(saved);
  for (const change of [sql`update payroll_item_lines set amount_cents = 1 where payroll_item_id = ${id}`, sql`delete from payroll_item_lines where payroll_item_id = ${id}`]) expect(await reason(run(change))).toBe('IMMUTABLE_RECORD');
  // Its days are paid in another period, with lines of its own.
  const [{ id: again }] = (await closed()).employees;
  expect([again === id, await linesOf(again), await linesOf(id)]).toEqual([false, saved, saved]);
  const wrong = company.run((tx) => addLines(tx, { organizationId: company.id, userId: 'user' }, { id, gross_cents: 100 }, [{ kind: 'full', quantity: '1', rate_cents: 100, amount_cents: 99 }]));
  await expect(wrong).rejects.toThrow('add up');
  // Nobody else sees them, nor writes in the receipt of another company.
  const others = await createCompany(db);
  expect((await others.run((tx) => tx.execute(sql`select 1 from payroll_item_lines`))).rows).toEqual([]);
  expect(await reason(others.run((tx) => tx.execute(sql`insert into payroll_item_lines (id, organization_id, created_by, payroll_item_id, position, kind, quantity, rate_cents, amount_cents) values (${randomUUID()}, ${others.id}, 'user', ${id}, 99, 'full', 1, 100, 100)`)))).toContain('foreign key');
});

test('the PDF is drawn again when the receipt is signed, with the signature, and only who reads the payroll gets it', async () => {
  const [{ id }] = (await closed()).employees;
  const ask = async () => { const answer = await PDF(new Request('https://app.test/'), at(id)); return { status: answer.status, place: answer.status === 200 ? ((await answer.json()).url as string) : '' }; };
  const make = () => makeReceiptPdf({ organizationId: company.id, receiptId: id });
  expect((await ask()).status).toBe(202);
  expect((await db.execute(sql`select data from pgboss.job where name = 'receipt.pdf' and data->>'receiptId' = ${id}`)).rows).toEqual([{ data: { organizationId: company.id, receiptId: id } }]);
  await make();
  expect((await ask()).status).toBe(200);

  const file = await draw();
  await files.storage.write(file, new Uint8Array(await sharp({ create: { width: 300, height: 100, channels: 4, background: 'black' } }).png().toBuffer()), 'image/png');
  await sign(id, file);
  expect((await ask()).status).toBe(202);
  await make();
  const { place } = await ask();
  const bytes = new Uint8Array(await (await fetch(place)).arrayBuffer());
  const { text } = await extractText(bytes.slice(), { mergePages: true });
  for (const part of ['José', 'Casa de prueba', '$675.00', 'Firmó el', 'No sustituye']) expect(text).toContain(part);
  expect(await extractImages(bytes.slice(), 1)).toHaveLength(1);
  await as('resident', [company.project]);
  expect((await ask()).status).toBe(403);
  await as('manager', []);
  expect((await ask()).status).toBe(404);
});
