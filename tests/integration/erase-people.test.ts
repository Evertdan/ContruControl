import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { accept } from '@/core/access/application/accept-invitation';
import { createOrganization } from '@/core/access/application/create-organization';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { newShareToken } from '@/lib/server/share-token';
import { createCompany, reason } from './fixtures';

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
// Only the owner of the tables can move the date or read what is kept.
const owner = createDatabase(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
type Company = Awaited<ReturnType<typeof createCompany>>;
let company: Company;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => { company = await createCompany(db); });
afterAll(() => Promise.all([db.$client.end(), owner.$client.end()]));

/** An account with everything that the app keeps of a person. */
async function person(name: string, isVerified = true) {
  const id = randomUUID();
  const email = `${id}@ejemplo.test`;
  await db.execute(sql`insert into auth_users (id, name, email, email_verified, phone, terms_version, terms_accepted_at, terms_ip, terms_hash) values (${id}, ${name}, ${email}, ${isVerified}, '7715550100', '2026-12', '2026-12-30T18:00:00Z', '192.0.2.7', 'huella')`);
  await db.execute(sql`insert into auth_sessions (id, user_id, token, expires_at, ip_address, user_agent) values (${randomUUID()}, ${id}, ${randomUUID()}, now() + interval '7 days', '192.0.2.7', 'Teléfono')`);
  await db.execute(sql`insert into auth_accounts (id, user_id, account_id, provider_id, password) values (${randomUUID()}, ${id}, ${id}, 'credential', 'protegida')`);
  await db.execute(sql`insert into auth_two_factors (id, user_id, secret, recovery_codes) values (${randomUUID()}, ${id}, 'clave', 'códigos')`);
  await db.execute(sql`insert into auth_verifications (id, identifier, value, expires_at) values (${randomUUID()}, ${`forget-password-otp-${email}`}, 'código:0', now()), (${randomUUID()}, ${`trust-device-${id}`}, ${id}, now())`);
  await db.execute(sql`insert into user_settings (user_id, name, phone, photo_jpeg, signature_png) values (${id}, ${name}, '7715550100', '\\x01', '\\x02')`);
  await db.execute(sql`insert into push_subscriptions (id, user_id, endpoint, p256dh, auth) values (${randomUUID()}, ${id}, ${`https://push.test/${id}`}, 'a', 'b')`);
  return { id, email };
}
type Person = Awaited<ReturnType<typeof person>>;
const join = ({ id, email }: Person, where: Company, status: 'active' | 'revoked' | 'pending' | 'cancelled' = 'active') =>
  where.run((tx) => tx.execute(sql`insert into team_members (id, organization_id, created_by, user_id, email, role, status) values (${randomUUID()}, ${where.id}, 'user', ${status === 'pending' || status === 'cancelled' ? null : id}, ${email}, 'admin', ${status === 'cancelled' ? 'revoked' : status})`));
const places = { auth_users: 'id', auth_sessions: 'user_id', auth_accounts: 'user_id', auth_two_factors: 'user_id', user_settings: 'user_id', push_subscriptions: 'user_id' };
/** How many things of them are left. */
async function left({ id, email }: Person) {
  const of = await Promise.all(Object.entries(places).map(async ([table, column]) => (await db.execute(sql`select 1 from ${sql.identifier(table)} where ${sql.identifier(column)} = ${id}`)).rows.length));
  const codes = (await db.execute(sql`select 1 from auth_verifications where value = ${id} or identifier like ${`%${email}`}`)).rows.length;
  return of.reduce((sum, one) => sum + one, codes);
}
const everything = Object.keys(places).length + 2;
const ripen = ({ id }: Company) => owner.execute(sql`update organizations set closure_requested_at = now() - interval '31 days', closure_requested_by = 'user' where id = ${id}`);
async function erase(one: Company) {
  await ripen(one);
  await one.run((tx) => tx.execute(sql`select erase_organization(${one.id})`));
}
const kept = async ({ id }: Person) => (await owner.execute(sql`select * from kept_acceptances where user_id = ${id}`)).rows;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('who belonged to an erased company and to no other goes with it: active or former', async () => {
  const [active, former] = [await person('Activa'), await person('Anterior')];
  await join(active, company);
  await join(former, company, 'revoked');
  const stranger = await person('Ajena');
  // An invitation that nobody accepted does not make them part of the other company, which keeps it.
  const other = await createCompany(db);
  await join(active, other, 'pending');
  await erase(company);
  expect(await Promise.all([active, former].map(left))).toEqual([0, 0]);
  expect(await left(stranger)).toBe(everything);
  expect((await other.run((tx) => tx.execute(sql`select email from team_members`))).rows).toEqual([{ email: active.email }]);
});

test('an invitation that was never accepted takes nobody, and nothing of them is kept', async () => {
  const invited = [await person('Invitada'), await person('Cancelada'), await person('Sin verificar', false)] as const;
  await join(invited[0], company, 'pending');
  await join(invited[1], company, 'cancelled'); // perhaps the email was a mistake
  await join(invited[2], company, 'pending');
  await erase(company);
  expect(await Promise.all(invited.map(left))).toEqual([everything, everything, everything]);
  expect(await Promise.all(invited.map(kept))).toEqual([[], [], []]);
});

test('who is in another company stays whole, and so does what that company wrote about them', async () => {
  const [works, left_, founder] = [await person('Trabaja'), await person('Trabajó'), await person('Fundadora')];
  const other = await createCompany(db);
  await join(works, other);
  await join(left_, other, 'revoked');
  await other.run((tx) => tx.execute(sql`insert into audit_log (id, organization_id, created_by, action, entity_type, entity_id, summary) values (${randomUUID()}, ${other.id}, ${left_.id}, 'project.create', 'project', ${other.project}, 'Trabajó creó una obra.')`));
  const session = (await db.execute<{ id: string }>(sql`select id from auth_sessions where user_id = ${founder.id}`)).rows[0]!.id;
  const own = randomUUID();
  await createOrganization({ userId: founder.id, sessionId: session, organizationId: null }, { id: own, name: 'Propia', rfc: null, company_type: 'Comercial', address: null });
  for (const one of [works, left_, founder]) await join(one, company);
  await erase(company);
  expect(await Promise.all([works, left_, founder].map(left))).toEqual([everything, everything, everything]);
  expect(await Promise.all([works, left_, founder].map(kept))).toEqual([[], [], []]); // their account still has it
  expect((await other.run((tx) => tx.execute(sql`select summary from audit_log`))).rows).toEqual([{ summary: 'Trabajó creó una obra.' }]);
  // The last company takes them.
  await erase(other);
  expect([await left(works), await left(left_), await left(founder)]).toEqual([0, 0, everything]);
});

test('only the proof of what they accepted stays, out of reach of the app', async () => {
  const [one, unverified] = [await person('Ana Torres'), await person('Nadie', false)];
  await join(one, company);
  await join(unverified, company);
  await erase(company);
  expect(await kept(one)).toEqual([{ user_id: one.id, closed_account_id: company.id, name: 'Ana Torres', email: one.email, terms_version: '2026-12', terms_accepted_at: expect.any(String), terms_ip: '192.0.2.7', terms_hash: 'huella', erased_at: expect.any(String) }]);
  expect(await kept(unverified)).toEqual([]); // nobody proved that the email was theirs
  expect((await db.execute(sql`select 1 from kept_acceptances`)).rows).toEqual([]);
  expect([(await db.execute(sql`delete from kept_acceptances`)).rowCount, (await kept(one)).length]).toEqual([0, 1]);
  // The app cannot take anybody else by pretending.
  const other = await person('Otra');
  expect(await reason(db.transaction(async (tx) => { await tx.execute(sql`select set_config('app.erasing', 'on', true)`); await tx.execute(sql`delete from auth_users where id = ${other.id}`); }))).toBe('IMMUTABLE_RECORD');
});

test('who is joining another company while the erasing runs stays, and who arrives late joins nothing', async () => {
  const [early, late, invited] = [await person('Temprana'), await person('Tarde'), await person('Invitada tarde')];
  for (const one of [early, late, invited]) await join(one, company);
  const other = await createCompany(db);
  const { token, hash } = newShareToken(other.id);
  await join(invited, other, 'pending');
  await other.run((tx) => tx.execute(sql`update team_members set invitation_hash = ${hash}, invitation_expires_at = now() + interval '1 day'`));
  await ripen(company);
  const own = { id: randomUUID(), name: 'Propia', rfc: null, company_type: 'Comercial', address: null };
  const found = async (id: string) => (await db.execute<{ id: string }>(sql`select id from auth_sessions where user_id = ${id}`)).rows[0]!.id;
  const [lateSession, invitedSession] = [await found(late.id), await found(invited.id)];
  // She is creating hers: the erasing waits for her.
  let erased!: Promise<unknown>;
  let arrivals!: Promise<unknown>[];
  const { addAdmin, insertOrganization } = await import('@/db/new-organization');
  const { withOrganization } = await import('@/db/tenant');
  const mine = randomUUID();
  await withOrganization(db, mine, async (tx) => {
    await insertOrganization(tx, { ...own, id: mine, tax_regime: null });
    await addAdmin(tx, mine, early.id);
    erased = company.run(async (erasing) => {
      await erasing.execute(sql`select erase_organization(${company.id})`);
      // These two arrive when they are already erased, but it is not saved yet.
      arrivals = [createOrganization({ userId: late.id, sessionId: lateSession, organizationId: null }, own), accept({ userId: invited.id, sessionId: invitedSession, organizationId: null }, token, db)].map((one) => one.then(() => 'joined', (error) => error.code));
      await wait(1_000);
    });
    await wait(1_000);
  });
  await erased;
  expect(await Promise.all(arrivals)).toEqual(['UNAUTHENTICATED', 'UNAUTHENTICATED']);
  expect(await Promise.all([early, late, invited].map(left))).toEqual([everything, 0, 0]);
  expect((await db.execute(sql`select 1 from organizations where id = ${own.id}`)).rows).toEqual([]);
  expect((await other.run((tx) => tx.execute(sql`select status, user_id from team_members`))).rows).toEqual([{ status: 'pending', user_id: null }]);
});
