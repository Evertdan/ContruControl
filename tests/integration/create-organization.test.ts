import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { GET as getMe } from '@/app/api/me/route';
import { POST } from '@/app/api/organizations/route';
import { getSubscription } from '@/core/billing/application/subscription';
import { getAuthContext } from '@/core/access/application/get-auth-context';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { withOrganization } from '@/db/tenant';

type Session = { userId: string; organizationId: string | null; sessionId: string };
const session = vi.hoisted(() => ({ current: null as Session | null }));
vi.mock('@/lib/server/session', () => ({ currentIdentity: async () => session.current }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
afterAll(() => db.$client.end());

/** A person with a verified account and an open session, who still has no company. */
async function enter(): Promise<Session> {
  const [userId, sessionId] = [randomUUID(), randomUUID()];
  await db.execute(sql`insert into auth_users (id, name, email, email_verified, phone, terms_version, terms_accepted_at) values (${userId}, 'Persona de Prueba', ${`${userId}@ejemplo.test`}, true, '7715550100', '1', now())`);
  await db.execute(sql`insert into auth_sessions (id, user_id, token, expires_at) values (${sessionId}, ${userId}, ${randomUUID()}, now() + interval '1 day')`);
  return { userId, sessionId, organizationId: null };
}
async function create(changes: object = {}) {
  const answer = await POST(new Request('https://app.test/api/organizations', { method: 'POST', body: JSON.stringify({ id: randomUUID(), name: 'Constructora de Prueba', rfc: '', company_type: 'Comercial', address: 'Pachuca, Hidalgo', ...changes }) }));
  return { status: answer.status, body: await answer.json() };
}
const activeOf = async ({ sessionId }: Session) => (await db.execute<{ id: string | null }>(sql`select active_organization_id as id from auth_sessions where id = ${sessionId}`)).rows[0]!.id;

test('who creates the company is its Admin, enters it and starts a trial of 30 days', async () => {
  session.current = null;
  expect((await create()).status).toBe(401);

  const person = (session.current = await enter());
  const { status, body } = await create();
  expect({ status, body }).toEqual({ status: 201, body: { id: expect.any(String), name: 'Constructora de Prueba', version: 1, is_same: true } });
  expect(await activeOf(person)).toBe(body.id);

  session.current = { ...person, organizationId: body.id };
  expect((await (await getMe(new Request('https://app.test/api/me'))).json()).organization).toMatchObject({ id: body.id, name: 'Constructora de Prueba', role: 'admin', read_only_since: null });
  expect(await getSubscription(await getAuthContext(session.current, db), db)).toMatchObject({ plan: 'trial', status: 'trialing', trial_days_left: 30 });
  const { rows } = await withOrganization(db, body.id, (tx) => tx.execute(sql`select m.email, m.status, a.summary from team_members m, audit_log a`));
  expect(rows).toEqual([{ email: `${person.userId}@ejemplo.test`, status: 'active', summary: 'Creó la empresa Constructora de Prueba.' }]);
});

test('the tax regime is optional, and must be one for the RFC of the company', async () => {
  session.current = await enter();
  const { status, body } = await create({ rfc: 'COT1503157H9', tax_regime: '601' });
  expect([status, body.is_same]).toEqual([201, true]);
  const { rows } = await withOrganization(db, body.id, (tx) => tx.execute(sql`select tax_regime from organizations where id = ${body.id}`));
  expect(rows).toEqual([{ tax_regime: '601' }]);
  expect((await create({ id: body.id, rfc: 'COT1503157H9', tax_regime: '626' })).body.is_same).toBe(false);
  expect(await create({ rfc: 'COT1503157H9', tax_regime: '612' })).toMatchObject({ status: 422, body: { error: { fields: { tax_regime: 'Ese régimen no es para una empresa. Revisa el RFC o elige otro.' } } } });
  expect((await create({ tax_regime: '' })).status).toBe(201);
});

test('sending it again creates nothing else, and the id of another company does not open it', async () => {
  const person = (session.current = await enter());
  const id = randomUUID();
  for (let i = 0; i < 12; i++) expect((await create({ id })).body.is_same).toBe(true); // more than the new ones of a day
  expect(await create({ id, name: 'Otro nombre' })).toEqual({ status: 201, body: { id, name: 'Constructora de Prueba', version: 1, is_same: false } });
  const { rows } = await withOrganization(db, id, (tx) => tx.execute(sql`select 1 from team_members`));
  expect(rows).toHaveLength(1);

  const other = (session.current = await enter());
  expect(await create({ id })).toMatchObject({ status: 409, body: { error: { code: 'IDEMPOTENCY_CONFLICT' } } });
  expect([await activeOf(person), await activeOf(other)]).toEqual([id, null]);
});

test('it says which field to correct, and one person cannot create companies without end', async () => {
  session.current = await enter();
  const refused = await create({ name: ' ', rfc: 'ABC', company_type: 'Otra' });
  expect(refused).toMatchObject({ status: 422, body: { error: { code: 'VALIDATION_FAILED' } } });
  expect(Object.keys(refused.body.error.fields).sort()).toEqual(['company_type', 'name', 'rfc']);
  for (let i = 0; i < 10; i++) expect((await create()).status).toBe(201);
  expect((await create()).status).toBe(429);
});
