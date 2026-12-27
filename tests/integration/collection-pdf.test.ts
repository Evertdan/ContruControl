import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { extractText } from 'unpdf';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as PDF } from '@/app/api/receivables/[id]/payments/[paymentId]/pdf/route';
import { POST as PAY } from '@/app/api/receivables/[id]/payments/route';
import { GET as READ } from '@/app/api/receivables/[id]/route';
import { makeCollectionPdf } from '@/core/finance/application/collection-pdf';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';
import { startStorage } from './storage';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let files: Awaited<ReturnType<typeof startStorage>>;
let company: Awaited<ReturnType<typeof createCompany>>;
let [id, payment] = ['', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  files = await startStorage();
  for (const [name, value] of Object.entries({ DATABASE_URL: url, ...files.variables })) vi.stubEnv(name, value);
});
beforeEach(async () => {
  company = await createCompany(db);
  [id, payment] = [randomUUID(), randomUUID()];
  await run(sql`insert into receivables (id, organization_id, created_by, client_id, debtor_name, project_id, source_type, description, due_date, subtotal_cents, tax_cents, total_cents)
    select ${id}, organization_id, 'user', client_id, 'Familia García', id, 'advance', 'Anticipo de Casa', '2026-01-05', 1000000, 160000, 1160000 from projects where id = ${company.project}`);
  await as('manager');
  await PAY(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: payment, amount_cents: 6_000_00, paid_on: '2026-01-06', payment_method: 'transfer' }) }), at());
});
afterAll(async () => {
  await db.$client.end();
  files?.stop();
});

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const at = () => ({ params: Promise.resolve({ id }) });
const ask = async (account = id, paymentId = payment) => { const answer = await PDF(new Request('https://app.test/'), { params: Promise.resolve({ id: account, paymentId }) }); return { status: answer.status, url: answer.status === 200 ? ((await answer.json()).url as string) : '' }; };
const make = () => makeCollectionPdf({ organizationId: company.id, paymentId: payment });
const textOf = async (place: string) => (await extractText(new Uint8Array(await (await fetch(place)).arrayBuffer()), { mergePages: true })).text;

test('the receipt is drawn once, and again when its payment is cancelled', async () => {
  expect((await ask()).status).toBe(202);
  expect((await db.execute(sql`select data from pgboss.job where name = 'collection.pdf' and data->>'paymentId' = ${payment}`)).rows).toEqual([{ data: { organizationId: company.id, paymentId: payment } }]);
  await make();
  const text = await textOf((await ask()).url);
  for (const part of [/TRX-\d{4}-000001/, /Anticipo de Casa/, /\$6,000\.00/, /Familia García, por transferencia/, /No sustituye la factura CFDI/]) expect(text).toMatch(part);
  await run(sql`update receivable_payments set cancelled_at = now(), cancel_reason = 'Rebotó' where id = ${payment}`);
  expect((await ask()).status).toBe(202);
  await make();
  expect(await textOf((await ask()).url)).toContain('Recibo de pago cancelado');
});

test('only who reaches the account gets it, with a payment of that account', async () => {
  expect([(await ask(randomUUID())).status, (await ask(id, randomUUID())).status, (await ask(id, '-'.repeat(36))).status]).toEqual([404, 404, 404]);
  await as('manager', []);
  expect((await ask()).status).toBe(404);
  await as('resident');
  expect((await ask()).status).toBe(403);
});

test('the reminder is for the contact of the client, and there is none when nothing is owed', async () => {
  const reminder = async () => (await (await READ(new Request('https://app.test/'), at())).json()).reminder;
  const { message, url: link } = await reminder();
  expect(message).toBe('Hola, Contacto. El pago de «Anticipo de Casa» por $5,600.00 venció el 5 ene 2026. ¿Nos confirmas la fecha de pago?');
  expect(link).toContain('https://wa.me/525500000000?text=');
  for (const change of [sql`status = 'paid', paid_cents = total_cents`, sql`status = 'cancelled', paid_cents = 0`]) {
    await run(sql`update receivables set ${change} where id = ${id}`);
    expect(await reminder()).toBeNull();
  }
});

test('the one of an estimate goes by its folio, in the receipt and in the reminder', async () => {
  const estimate = randomUUID();
  await run(sql`insert into estimates (id, organization_id, created_by, project_id, folio, issue_date, due_date, subtotal_cents, tax_rate, tax_cents, total_cents) values (${estimate}, ${company.id}, 'user', ${company.project}, 'EST-2026-007', '2026-01-01', '2026-01-05', 1000000, 0.16, 160000, 1160000)`);
  await run(sql`update receivables set source_type = 'estimate', source_id = ${estimate} where id = ${id}`);
  await make();
  const text = await textOf((await ask()).url);
  expect(text).toContain('EST-2026-007');
  expect(text).not.toContain('TRX-');
  expect((await (await READ(new Request('https://app.test/'), at())).json()).reminder.message).toContain('La estimación EST-2026-007 por $5,600.00');
});
