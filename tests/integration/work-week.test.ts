import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { PATCH as COMPANY } from '@/app/api/settings/organization/route';
import { GET, PATCH } from '@/app/api/settings/work-week/route';
import { getWorkWeek } from '@/core/settings/application/work-week';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase, type Database } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
const owner = createDatabase(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
let company: Awaited<ReturnType<typeof createCompany>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => { company = await createCompany(db); await as('admin'); });
afterAll(() => Promise.all([db.$client.end(), owner.$client.end()]));

const as = async (role: Role) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, [company.project]));
const request = (body: object) => new Request('https://app.test', { method: 'PATCH', body: JSON.stringify(body) });
const send = async (body: object) => { const answer = await PATCH(request(body)); return { status: answer.status, body: await answer.json() }; };
const read = async () => (await GET(new Request('https://app.test'))).json();
const usual = { monday_hours: '8', tuesday_hours: '8', wednesday_hours: '8', thursday_hours: '8', friday_hours: '8', saturday_hours: '6', sunday_hours: '0', wage_includes_rest: null, wage_zone: 'general' };
/** 34 hours, under the maximum of every year. */
const short = { ...usual, monday_hours: '4', tuesday_hours: '7.50', wednesday_hours: '6.5', thursday_hours: '6', friday_hours: '6', saturday_hours: '4' };

test('an Admin saves the week, the rest and the zone, and it is recorded', async () => {
  expect(await read()).toMatchObject({ ...usual, version: 1, limit: { hours: expect.any(Number), year: expect.any(Number) } });
  const saved = { ...short, tuesday_hours: '7.5', wage_includes_rest: false, wage_zone: 'border', version: 2 };
  expect(await send({ ...short, wage_includes_rest: false, wage_zone: 'border', version: 1 })).toMatchObject({ status: 200, body: saved });
  expect(await read()).toMatchObject(saved);
  expect(await send(saved)).toMatchObject({ status: 200, body: { version: 2 } }); // the same again changes nothing
  const { rows } = await company.run((tx) => tx.execute(sql`select action, summary, changes from audit_log`));
  expect(rows).toEqual([{ action: 'organization.update', summary: 'Cambió la jornada y el descanso.', changes: expect.objectContaining({ monday_hours: { from: '8', to: '4' }, wage_includes_rest: { from: null, to: false }, wage_zone: { from: 'general', to: 'border' } }) }]);
});

test('a week over the maximum of the year is refused, and one at the maximum is not', async () => {
  const { limit: { hours, year } } = await read();
  const week = (sunday_hours: number) => send({ ...short, sunday_hours: String(sunday_hours), version: 1 });
  expect(await week(hours - 34 + 0.25)).toMatchObject({ status: 422, body: { error: { code: 'VALIDATION_FAILED', message: `Tu semana suma ${hours + 0.25} horas. El máximo de ${year} es de ${hours}.` } } });
  expect(await read()).toMatchObject({ ...usual, version: 1 });
  expect(await week(hours - 34)).toMatchObject({ status: 200 });
});

test('the maximum is the one of today for the company', async () => {
  const undo = new Error('undo');
  await owner.transaction(async (tx) => {
    // There are 26 hours between these two places, so the last rule has started in one and not in the other.
    await tx.execute(sql`delete from labor_trade_minimums`);
    await tx.execute(sql`delete from labor_rules`);
    await tx.execute(sql`insert into labor_rules values ('2020-01-01', 50, 9, 4, 1, 1), ((now() at time zone 'Pacific/Kiritimati')::date, 30, 9, 4, null, null)`);
    const person = { userId: 'user', organizationId: company.id, role: 'admin' } as Parameters<typeof getWorkWeek>[0];
    for (const [zone, hours] of [['Etc/GMT+12', 50], ['Pacific/Kiritimati', 30]] as const) {
      await tx.execute(sql`update organizations set timezone = ${zone} where id = ${company.id}`);
      expect((await getWorkWeek(person, tx as unknown as Database)).limit.hours).toBe(hours);
    }
    throw undo;
  }).catch((error) => { if (error !== undo) throw error; });
});

test('the answer about the rest can change, but not go back to unanswered', async () => {
  expect(await send({ ...short, version: 1 })).toMatchObject({ status: 200, body: { wage_includes_rest: null } });
  expect(await send({ ...short, wage_includes_rest: true, version: 2 })).toMatchObject({ status: 200 });
  expect(await send({ ...short, version: 3 })).toMatchObject({ status: 422, body: { error: { fields: { wage_includes_rest: 'Elige Sí o No.' } } } });
  expect(await send({ ...short, wage_includes_rest: false, version: 3 })).toMatchObject({ status: 200, body: { wage_includes_rest: false } });
});

test('each wrong field says what to do, and nothing missing is erased', async () => {
  const wrong = { monday_hours: '', tuesday_hours: '24.5', wednesday_hours: '-1', thursday_hours: '8.123', friday_hours: 8, wage_includes_rest: 'no', wage_zone: 'north' };
  const { status, body } = await send({ ...usual, ...wrong, version: 1 });
  expect([status, Object.keys(body.error.fields)]).toEqual([422, Object.keys(wrong)]);
  expect(body.error.fields.tuesday_hours).toBe('Escribe de 0 a 24 horas, con hasta 2 decimales.');
  expect((await send({ monday_hours: '4', version: 1 })).status).toBe(422);
  expect((await send({ ...short, name: 'Otra', version: 1 })).status).toBe(422);
  expect(await read()).toMatchObject({ ...usual, version: 1 });
});

test('a late edit gets the current data, also after a change of the company, and only an Admin edits', async () => {
  const data = { name: 'Constructora López', tax_regime: null, rfc: null, address: null, phone: null, document_header_text: null, document_footer_text: null, document_primary_color: '#F58220', tax_rate: '0.16', quote_validity_days: 30, progress_gap_alert: '0.1', auto_approve_limit_cents: 200000, manager_approve_limit_cents: 2000000 };
  expect((await COMPANY(request({ ...data, version: 1 }))).status).toBe(200);
  expect(await send({ ...short, version: 1 })).toMatchObject({ status: 409, body: { error: { code: 'VERSION_CONFLICT', current: { ...usual, version: 2 } } } });
  for (const [role, reads] of [['manager', 200], ['resident', 403], ['accountant', 403]] as const) {
    await as(role);
    expect([(await GET(new Request('https://app.test'))).status, (await send({ ...short, version: 2 })).status]).toEqual([reads, 403]);
  }
});
