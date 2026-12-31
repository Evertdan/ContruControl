import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET, PATCH } from '@/app/api/settings/organization/route';
import { POST as EXPENSE } from '@/app/api/transactions/route';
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
beforeEach(async () => { company = await createCompany(db); await as('admin'); });
afterAll(() => db.$client.end());

const as = async (role: Role, where = company) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(where, role, [where.project]));
const send = (body: object) => PATCH(new Request('https://app.test', { method: 'PATCH', body: JSON.stringify(body) }));
const read = () => GET(new Request('https://app.test'));
const defaults = {
  name: 'Constructora ficticia', tax_regime: null, rfc: null, address: null, phone: null, document_header_text: null, document_footer_text: null, document_primary_color: '#F58220',
  tax_rate: '0.16', quote_validity_days: 30, progress_gap_alert: '0.1', auto_approve_limit_cents: 200000, manager_approve_limit_cents: 2000000,
};

test('the company data is edited, validated and recorded', async () => {
  expect(await (await read()).json()).toEqual({ ...defaults, logo_file_id: null, version: 1 });
  const typed = { ...defaults, version: 1, rfc: 'cot-150315-7h9', phone: '+52 771 555 0101', tax_regime: '601', address: 'Av. Principal 123', document_footer_text: ' Gracias ', document_primary_color: '#1a2b3c', tax_rate: '0.080', quote_validity_days: 15, progress_gap_alert: '0', auto_approve_limit_cents: 0 };
  const saved = { ...typed, version: 2, logo_file_id: null, rfc: 'COT1503157H9', phone: '7715550101', document_footer_text: 'Gracias', document_primary_color: '#1A2B3C', tax_rate: '0.08' };
  const answer = await send(typed);
  expect([answer.status, await answer.json()]).toEqual([200, saved]);
  expect(await (await read()).json()).toEqual(saved);
  // Saving the same again changes nothing.
  expect(await (await send({ ...typed, version: 2 })).json()).toEqual(saved);
  const { rows } = await company.run((tx) => tx.execute(sql`select summary, changes from audit_log`));
  expect(rows).toMatchObject([{ summary: 'Cambió los datos de la empresa.', changes: { tax_rate: { from: '0.16', to: '0.08' }, rfc: { from: null, to: 'COT1503157H9' } } }]);
});

test('a regime written before the list stays until somebody changes it', async () => {
  await company.run((tx) => tx.execute(sql`update organizations set tax_regime = 'General de Ley' where id = ${company.id}`));
  const { version } = await (await read()).json();
  const kept = await send({ ...defaults, version, tax_regime: 'General de Ley', address: 'Av. Principal 123' });
  expect([kept.status, (await kept.json()).tax_regime]).toEqual([200, 'General de Ley']);
  const other = await send({ ...defaults, version: version + 1, tax_regime: 'Otro texto' });
  expect([other.status, (await other.json()).error.fields]).toEqual([422, { tax_regime: 'Elige un régimen de la lista.' }]);
  // Changing only the RFC may leave the regime wrong.
  expect((await send({ ...defaults, version: version + 1, tax_regime: '612' })).status).toBe(200);
  expect((await send({ ...defaults, version: version + 2, tax_regime: '612', rfc: 'COT1503157H9' })).status).toBe(422);
});

test('a new limit applies from the next expense', async () => {
  const spend = async () => (await (await EXPENSE(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), type: 'expense', project_id: company.project, category: 'materials', description: 'Cemento', occurred_on: '2026-01-21', total_cents: 100_00, payment_method: 'cash', has_invoice: false }) }))).json()).status;
  await as('resident');
  expect(await spend()).toBe('approved');
  await as('admin');
  await send({ ...defaults, version: 1, auto_approve_limit_cents: 50_00 });
  await as('resident');
  expect(await spend()).toBe('pending');
});

test('each wrong field says what to do', async () => {
  const wrong = { name: '', rfc: 'X', phone: '1', document_primary_color: 'red', tax_rate: '16', quote_validity_days: 0, progress_gap_alert: '-0.1', auto_approve_limit_cents: 1.5, manager_approve_limit_cents: -1 };
  const answer = await send({ ...defaults, version: 1, ...wrong });
  expect([answer.status, Object.keys((await answer.json()).error.fields)]).toEqual([422, Object.keys(defaults).filter((name) => name in wrong)]);
  const limits = await send({ ...defaults, version: 1, manager_approve_limit_cents: 100 });
  expect((await limits.json()).error.fields).toEqual({ manager_approve_limit_cents: 'El límite del gerente no puede ser menor que el automático.' });
  const partial = await send({ version: 1, name: 'Otra' });
  expect(partial.status).toBe(422);
  expect((await send({ ...defaults, version: 1, organization_id: company.id })).status).toBe(422);
  expect(await (await read()).json()).toMatchObject(defaults);
});

test('a late edit gets the current data, and only an Admin edits', async () => {
  await send({ ...defaults, version: 1, name: 'Constructora López' });
  const late = await send({ ...defaults, version: 1, name: 'Tarde' });
  expect([late.status, (await late.json()).error]).toMatchObject([409, { code: 'VERSION_CONFLICT', current: { name: 'Constructora López', version: 2 } }]);
  for (const [role, reads] of [['manager', 200], ['resident', 403], ['accountant', 403]] as const) {
    await as(role);
    expect([(await read()).status, (await send({ ...defaults, version: 2 })).status]).toEqual([reads, 403]);
  }
  await as('admin', await createCompany(db));
  expect(await (await send({ ...defaults, version: 1, name: 'Otra empresa' })).json()).toMatchObject({ name: 'Otra empresa' });
  await as('admin');
  expect(await (await read()).json()).toMatchObject({ name: 'Constructora López' });
});
