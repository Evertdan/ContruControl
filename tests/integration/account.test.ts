import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as KEEP } from '@/app/api/account/close/cancel/route';
import { GET as STATE, POST as CLOSE } from '@/app/api/account/close/route';
import { GET as LAST, POST } from '@/app/api/account/export/route';
import { GET as PLAN } from '@/app/api/settings/subscription/route';
import { eraseClosedAccounts } from '@/core/account/application/close-account';
import { makeAccountPart } from '@/core/account/application/export-account';
import { fileServices } from '@/core/files/application/files';
import { sendNoticeMail } from '@/core/notifications/application/mail';
import { watchAll } from '@/core/notifications/application/watch';
import type { Role } from '@/core/shared/permissions';
import { exported, internal } from '@/db/account';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import type { Tasks } from '@/db/tasks';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, reason, signIn } from './fixtures';
import { startStorage } from './storage';

// As if the copy had everything: the real list is in `copy-content.test.ts`, and one test here puts something back.
const { missing } = vi.hoisted(() => ({ missing: [] as string[] }));
vi.mock('@/core/account/domain/copy-content', () => ({ missingFromCopy: missing }));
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
beforeEach(async () => {
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', '');
  missing.length = 0;
  company = await createCompany(db);
  await as('admin');
});
afterAll(async () => { await Promise.all([db.$client.end(), owner.$client.end()]); files?.stop(); });

const as = async (role: Role) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const ask = async (id: string) => { const answer = await POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id }) })); return { status: answer.status, body: await answer.json() }; };
/** Runs the tasks of the copy, one after another, as the queue does. */
async function make(exportId: string) {
  for (let part = 0; ; part += 1) {
    const [job] = await run(sql`select data from pgboss.job where name = 'account.export' and data ->> 'exportId' = ${exportId} and (data ->> 'part')::int = ${part}`);
    if (!job) return;
    await makeAccountPart(job.data as Tasks['account.export'], (work) => company.run(work), fileServices(), 10);
  }
}
const open = async ({ url: place }: { url: string }) => unzipSync(new Uint8Array(await (await fetch(place)).arrayBuffer()));
async function addFile(name: string, content: string, isLost = false) {
  const [id, key] = [randomUUID(), `files/${company.id}/${randomUUID()}`];
  await run(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, status) values (${id}, ${company.id}, 'user', ${key}, ${name}, 'image/jpeg', ${content.length}, 'ready')`);
  if (!isLost) await files.storage.write(key, new TextEncoder().encode(content), 'image/jpeg');
  return id;
}
/** A machine with its photo. */
async function addMachine(photo: string) {
  const id = randomUUID();
  await run(sql`insert into equipment (id, organization_id, created_by, name, kind, ownership, monthly_cost_cents, monthly_hours, meter_unit, meter_value, maintenance_interval) values (${id}, ${company.id}, 'user', 'Retro', 'machinery', 'owned', 1, 160, 'hours', 1, 250)`);
  await run(sql`insert into file_links (id, organization_id, created_by, file_id, entity_type, entity_id) values (${randomUUID()}, ${company.id}, 'user', ${photo}, 'equipment', ${id})`);
  return id;
}

test('every table of a company goes in the copy or is known to be internal', async () => {
  const tables = await run(sql`select c.table_name from information_schema.columns c join information_schema.tables t using (table_schema, table_name) where c.table_schema = 'public' and c.column_name = 'organization_id' and t.table_type = 'BASE TABLE'`);
  expect([...Object.keys(exported).filter((name) => name !== 'organizations'), ...internal].sort()).toEqual(tables.map((one) => one.table_name).sort());
});

test('the owner takes the data and the files, with nothing of others and no keys', async () => {
  const other = await createCompany(db);
  await other.run((tx) => tx.execute(sql`update projects set name = 'Obra de otra empresa'`));
  await run(sql`update projects set contract_cents = 53125050, name = '=1+1'`);
  const kept = [await addFile('losa/norte.jpg', '123456'), await addFile('muro.jpg', '7890123'), await addFile('perdida.jpg', '1', true)];
  const machine = await addMachine(kept[0]!);
  const id = randomUUID();
  expect(await ask(id)).toEqual({ status: 202, body: { status: 'pending' } });
  expect((await ask(id)).status).toBe(202); // asking again does not start another
  await make(id);
  const { status, body } = await ask(id);
  expect(status).toBe(200);
  const [data, ...parts] = await Promise.all(body.parts.map(open));
  expect(body.parts[0].name).toBe('Datos.zip');
  expect(parts.length).toBeGreaterThan(1); // they did not fit in one
  expect(Object.keys(data)).toHaveLength(Object.keys(exported).length + 1);
  const texts = Object.fromEntries(Object.entries(data as Record<string, Uint8Array>).map(([name, bytes]) => [name, strFromU8(bytes)]));
  const [titles, project, ...rest] = texts['Obras.csv']!.trim().split('\r\n').map((line) => line.split(','));
  expect(rest).toEqual([]);
  expect(project![titles!.indexOf('contract')]).toBe('531250.50');
  expect(project![titles!.indexOf('name')]).toBe("'=1+1");
  expect(texts['LÉEME.txt']).toContain('Los importes están en pesos.');
  expect(Object.values(texts).join()).not.toMatch(/otra empresa|storage_key|token_hash/);
  expect(texts['Archivos por registro.csv']).toMatch(new RegExp(`${kept[0]}.*equipment.*${machine}`));
  const all = Object.assign({}, ...parts) as Record<string, Uint8Array>;
  expect(strFromU8(all[`${kept[0]} losa_norte.jpg`]!)).toBe('123456');
  expect(strFromU8(all[`${kept[1]} muro.jpg`]!)).toBe('7890123');
  expect(strFromU8(all['No encontrados.txt']!)).toContain('perdida.jpg');
  expect(await run(sql`select summary from audit_log where action = 'organization.export'`)).toEqual([{ summary: 'Pidió una copia de todos los datos de la empresa.' }]);
});

test('a copy that failed starts again when it is asked for', async () => {
  const id = randomUUID();
  await ask(id);
  const waiting = () => run(sql`select data ->> 'part' as part from pgboss.job where name = 'account.export' and data ->> 'exportId' = ${id} and state = 'created'`);
  await run(sql`update pgboss.job set state = 'failed' where name = 'account.export' and data ->> 'exportId' = ${id}`);
  expect([(await ask(id)).status, (await ask(id)).status]).toEqual([202, 202]);
  expect(await waiting()).toEqual([{ part: '0' }]);
});

test('only an admin asks for it, three times a day, even after the plan ended', async () => {
  for (const role of ['manager', 'resident', 'accountant'] as const) {
    await as(role);
    expect((await ask(randomUUID())).status).toBe(403);
  }
  await as('admin');
  await run(sql`insert into subscriptions (id, organization_id, created_by, plan, status, trial_ends_at) values (${randomUUID()}, ${company.id}, 'system', 'trial', 'trialing', now() - interval '1 day')`);
  expect((await ask('x')).status).toBe(422);
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  for (const id of ids) expect((await ask(id)).status).toBe(202);
  expect((await ask(randomUUID())).body.error.code).toBe('RATE_LIMITED');
  expect((await ask(ids[0]!)).status).toBe(202);
});

test('the latest copy says how it goes, to any admin, and reading it starts nothing', async () => {
  const last = async () => { const answer = await LAST(new Request('https://app.test/')); return { status: answer.status, body: await answer.json() }; };
  expect(await last()).toEqual({ status: 200, body: { copy: null, left_today: 3 } });
  const id = randomUUID();
  await ask(id);
  await as('admin'); // another person
  expect((await last()).body).toMatchObject({ copy: { id, status: 'pending', parts: [] }, left_today: 2 });
  await run(sql`update pgboss.job set state = 'failed' where data ->> 'exportId' = ${id}`);
  expect((await last()).body.copy.status).toBe('failed');
  expect(await run(sql`select 1 from pgboss.job where data ->> 'exportId' = ${id} and state = 'created'`)).toEqual([]);
  await make(id);
  const { copy } = (await last()).body;
  expect(copy).toMatchObject({ id, status: 'ready', parts: [{ name: 'Datos.zip' }] });
  expect(Object.keys(await open(copy.parts[0]))).toContain('Empresa.csv');
  for (const role of ['manager', 'resident', 'accountant'] as const) {
    await as(role);
    expect((await last()).status).toBe(403);
  }
});

test('a copy that is no longer kept says so, and does not count for today', async () => {
  await run(sql`insert into audit_log (id, organization_id, created_by, created_at, action, entity_type, entity_id, summary) values (${randomUUID()}, ${company.id}, 'user', now() - interval '8 days', 'organization.export', 'organization', ${randomUUID()}, 'Pidió una copia.')`);
  expect(await (await LAST(new Request('https://app.test/'))).json()).toMatchObject({ copy: { status: 'expired', parts: [] }, left_today: 3 });
});

const close = async (name: string, more: object = { has_downloaded: true }) => { const answer = await CLOSE(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ name, ...more }) })); return { status: answer.status, body: await answer.json() }; };
const keep = async () => { const answer = await KEEP(new Request('https://app.test/', { method: 'POST' })); return { status: answer.status, body: await answer.json() }; };
// Only the owner of the tables can move the date.
const owner = createDatabase(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
const backdate = (days: number, where: Pick<typeof db, 'execute'>) => where.execute(sql`update organizations set closure_requested_at = now() - make_interval(days => ${days}) where id = ${company.id}`);
const goBack = (days: number) => backdate(days, owner);
const askedBy = (userId: string | null) => owner.execute(sql`update organizations set closure_requested_by = ${userId} where id = ${company.id}`);
/** As if this notice had gone out some hours before. */
const age = (step: 'week' | 'last', hours: number) => run(sql`update notifications set created_at = now() - make_interval(secs => ${hours * 3600}) where type = 'account' and dedupe_key like ${`%:${step}`}`);
const watch = () => watchAll(db, [company.id]);
/** A company with nothing left before it is erased, with the switch on. */
async function ripen(userId = 'user') {
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', 'on');
  await goBack(40);
  await askedBy(userId);
  await watch();
  await age('week', 8 * 24);
  await watch();
  await age('last', 25);
}
const state = async () => (await STATE(new Request('https://app.test/'))).json();
const openNotices = (userId?: string) => run(sql`select distinct title from notifications where type = 'account' and resolved_at is null and ${userId ? sql`user_id = ${userId}` : sql`true`}`).then((rows) => rows.map(({ title }) => title));
const exists = async (id: string) => (await db.execute(sql`select 1 from organizations where id = ${id}`)).rows.length === 1;

test('closing is confirmed with the name, says its date, and can be undone for 30 days', async () => {
  expect((await close('Otra')).body.error.fields.name).toContain('Escribe el nombre');
  const { status, body } = await close(' constructora  FICTICIA ');
  expect(status).toBe(200);
  expect((Date.parse(body.closes_at) - Date.now()) / 86_400_000).toBeCloseTo(30, 1);
  await goBack(5);
  const again = (await close('Constructora ficticia')).body.closes_at;
  expect((Date.parse(again) - Date.now()) / 86_400_000).toBeCloseTo(25, 1); // the date did not move
  expect((await (await PLAN(new Request('https://app.test/'))).json()).closes_at).toBe(again);
  await eraseClosedAccounts();
  expect(await exists(company.id)).toBe(true);
  expect([await keep(), await keep()]).toMatchObject([{ status: 200, body: { closes_at: null } }, { status: 200, body: { closes_at: null } }]);
  expect((await run(sql`select summary from audit_log where action = 'organization.close' order by created_at`)).map((one) => one.summary)).toEqual(['Pidió cerrar la cuenta y confirmó que ya descargó lo que debe conservar. Los datos se conservan hasta un nuevo aviso.', 'Canceló el cierre de la cuenta.']);
  await goBack(31);
  // While nothing is erased, there is still something to keep.
  await eraseClosedAccounts();
  expect([await exists(company.id), (await keep()).status]).toEqual([true, 200]);
  await ripen();
  expect((await keep()).status).toBe(409);
  for (const role of ['manager', 'resident', 'accountant'] as const) {
    await as(role);
    expect([(await close('Constructora ficticia')).status, (await keep()).status]).toEqual([403, 403]);
  }
});

test('after 30 days nothing of the company is left, not even its evidence, and the others stay whole', async () => {
  const other = await createCompany(db);
  await other.run((tx) => tx.execute(sql`insert into audit_log (id, organization_id, created_by, action, entity_type, entity_id, summary) values (${randomUUID()}, ${other.id}, 'user', 'project.create', 'project', ${other.project}, 'Creó una obra.')`));
  await files.storage.write(`files/${other.id}/a`, new Uint8Array([1]), 'image/jpeg');
  const logo = await addFile('logo.png', '123');
  await run(sql`update organizations set logo_file_id = ${logo} where id = ${company.id}`);
  await addMachine(await addFile('retro.jpg', '456'));
  const [{ storage_key: key }] = (await run(sql`select storage_key from files`)) as [{ storage_key: string }];
  await files.storage.write(key, new Uint8Array([4, 5, 6]), 'image/png');
  await files.storage.remove(key);
  // A folder where only old versions are left.
  await files.storage.write(`lonely/${company.id}/a`, new Uint8Array([7]), 'image/png');
  await files.storage.remove(`lonely/${company.id}/a`);
  expect(await files.countVersions(company.id)).toBeGreaterThan(1);
  await ask(randomUUID());
  const [log, day] = [randomUUID(), '2026-01-20'];
  await run(sql`insert into daily_logs (id, organization_id, created_by, project_id, log_date, weather, status, closed_at, closed_by) values (${log}, ${company.id}, 'user', ${company.project}, ${day}, 'sunny', 'closed', now(), 'user')`);
  await run(sql`insert into daily_log_notes (id, organization_id, created_by, daily_log_id, body) values (${randomUUID()}, ${company.id}, 'user', ${log}, 'Nota')`);
  const [employee, period, item] = [randomUUID(), randomUUID(), randomUUID()];
  await run(sql`insert into employees (id, organization_id, created_by, name, category, daily_wage_cents) values (${employee}, ${company.id}, 'user', 'José', 'Albañil', 40000)`);
  await run(sql`insert into employee_wages (id, organization_id, created_by, employee_id, starts_on, daily_wage_cents) values (${randomUUID()}, ${company.id}, 'user', ${employee}, ${day}, 40000)`);
  await run(sql`insert into payroll_periods (id, organization_id, created_by, starts_on, ends_on, status) values (${period}, ${company.id}, 'user', ${day}, ${day}, 'closed')`);
  await run(sql`insert into payroll_items (id, organization_id, created_by, period_id, employee_id, full_days, half_days, overtime_hours, gross_cents, net_cents) values (${item}, ${company.id}, 'user', ${period}, ${employee}, 1, 0, 0, 40000, 40000)`);
  await run(sql`insert into payroll_item_lines (id, organization_id, created_by, payroll_item_id, position, kind, quantity, rate_cents, amount_cents) values (${randomUUID()}, ${company.id}, 'user', ${item}, 1, 'full', 1, 40000, 40000)`);
  const attendance = randomUUID();
  await run(sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, daily_wage_cents, payroll_item_id) values (${attendance}, ${company.id}, 'user', ${employee}, ${company.project}, ${day}, 1, 40000, ${item})`);
  await run(sql`insert into payroll_item_days (id, organization_id, created_by, payroll_item_id, attendance_id, day_cents, rest_cents, double_cents, triple_cents, difference_cents) values (${randomUUID()}, ${company.id}, 'user', ${item}, ${attendance}, 40000, 0, 0, 0, 0)`);
  // Neither before asking nor before its date, whoever calls it.
  expect(await reason(run(sql`select erase_organization(${company.id})`))).toBe('CLOSURE_NOT_DUE');
  await goBack(29);
  expect(await reason(run(sql`select erase_organization(${company.id})`))).toBe('CLOSURE_NOT_DUE');
  expect(await reason(run(sql`delete from audit_log`))).toBe('IMMUTABLE_RECORD');
  await ripen();
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', '');
  await eraseClosedAccounts();
  expect(await exists(company.id)).toBe(true); // it is off until someone turns it on
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', 'on');
  await eraseClosedAccounts();
  expect(await exists(company.id)).toBe(false);
  for (const table of [...Object.keys(exported).filter((name) => name !== 'organizations'), ...internal]) expect({ table, rows: await run(sql`select 1 from ${sql.identifier(table)} where organization_id = ${company.id}`) }).toEqual({ table, rows: [] });
  expect(await run(sql`select 1 from pgboss.job where data ->> 'organizationId' = ${company.id}`)).toEqual([]);
  expect(await files.countVersions(company.id)).toBe(0);
  // The others keep their data, their files and the protection of their evidence.
  expect(await exists(other.id)).toBe(true);
  expect(await files.countVersions(other.id)).toBe(1);
  expect(await reason(other.run((tx) => tx.execute(sql`delete from audit_log`)))).toBe('IMMUTABLE_RECORD');
});

test('erasing a company does not stop the others from saving, and nobody can pretend to be erasing', async () => {
  const other = await createCompany(db);
  await ripen();
  await other.run(async (tx) => {
    await tx.execute(sql`update projects set name = 'Obra editada' where id = ${other.project}`);
    await eraseClosedAccounts();
    await tx.execute(sql`insert into audit_log (id, organization_id, created_by, action, entity_type, entity_id, summary) values (${randomUUID()}, ${other.id}, 'user', 'project.update', 'project', ${other.project}, 'Editó una obra.')`);
  });
  expect(await exists(company.id)).toBe(false);
  expect(await reason(other.run(async (tx) => {
    await tx.execute(sql`select set_config('app.erasing', 'on', true)`);
    await tx.execute(sql`delete from audit_log`);
  }))).toBe('IMMUTABLE_RECORD');
  // Nor put its own tables in the place of the real ones, nor bring the date forward.
  expect(await reason(db.execute(sql`create temp table pg_class (relname name)`))).toContain('permission denied');
  company = other;
  await backdate(31, db);
  expect(await reason(run(sql`select erase_organization(${other.id})`))).toBe('CLOSURE_NOT_DUE');
});

test('closing needs the word of the person that they downloaded what they must keep', async () => {
  for (const more of [{}, { has_downloaded: false }]) {
    const { status, body } = await close('Constructora ficticia', more);
    expect([status, Object.keys(body.error.fields)]).toEqual([422, ['has_downloaded']]);
  }
  expect((await (await PLAN(new Request('https://app.test/'))).json()).closes_at).toBeNull();
  expect((await close('Constructora ficticia')).status).toBe(200);
});

test('the admins are told when closing, 7 days before and 1 day before, once each, until it is cancelled', async () => {
  const [admin, accountant] = [await signIn(company, 'admin'), await signIn(company, 'accountant')];
  await as('admin');
  await close('Constructora ficticia');
  const mine = (userId: string) => run(sql`select title from notifications where type = 'account' and user_id = ${userId}`);
  expect([(await mine(admin.userId)).length, (await mine(accountant.userId)).length]).toEqual([1, 0]);
  await run(sql`update team_members set status = 'revoked' where user_id <> ${admin.userId}`);
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', 'on');
  vi.mocked(currentIdentity).mockResolvedValue(admin);
  /** As if this time had gone by: what was asked and what was told are older. */
  const pass = async (days: number) => {
    const { closes_at: before } = await state();
    await owner.execute(sql`update organizations set closure_requested_at = closure_requested_at - make_interval(secs => ${days * 86_400}) where id = ${company.id}`);
    const { closes_at: after } = await state();
    await run(sql`update notifications set created_at = created_at - make_interval(secs => ${days * 86_400}), dedupe_key = replace(dedupe_key, ${before}::text, ${after}::text) where type = 'account'`);
  };
  const seen: unknown[] = [];
  for (const days of [23.1, 6]) {
    await pass(days);
    const before = (await mine(admin.userId)).length;
    for (let i = 0; i < 2; i += 1) await watch();
    seen.push([(await mine(admin.userId)).length - before, await openNotices(admin.userId)]);
  }
  expect(seen).toEqual([[1, ['En una semana o menos se borran tus datos']], [1, ['Último aviso: tus datos se van a borrar']]]);
  expect((await keep()).status).toBe(200);
  expect(await run(sql`select 1 from notifications where type = 'account' and user_id = ${admin.userId} and resolved_at is null`)).toEqual([]);
});

test('nobody can silence the notice of the closing, not even by email', async () => {
  const person = await signIn(company, 'admin');
  await db.execute(sql`insert into user_settings (user_id, name, notification_types, email_notifications) values (${person.userId}, 'Persona ficticia', '[]', false)`);
  await close('Constructora ficticia');
  const [job] = await run(sql`select data from pgboss.job where name = 'notification.mail' and data ->> 'userId' = ${person.userId}`);
  const got: { subject: string; text: string }[] = [];
  await sendNoticeMail(job!.data as Tasks['notification.mail'], db, async (mail) => { got.push(mail); });
  expect(got[0]!.subject).toBe('Se pidió cerrar la cuenta · Constructora ficticia');
  expect(got[0]!.text).toContain('Ajustes');
  expect(got[0]!.text).not.toContain('Para dejar de recibir');
});

test('nothing is erased, not even a file, without its last notice a day before or without knowing who asked', async () => {
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', 'on');
  await files.storage.write(`files/${company.id}/a`, new Uint8Array([1]), 'image/jpeg');
  const isWhole = async () => { await eraseClosedAccounts(); return [await exists(company.id), await files.countVersions(company.id)]; };
  await goBack(40);
  await askedBy('user');
  expect(await isWhole()).toEqual([true, 1]); // nobody was told
  await watch();
  expect(await openNotices()).toEqual(['En una semana o menos se borran tus datos']); // an old closing also has its week
  await age('week', 6 * 24 - 1);
  await watch();
  expect([await openNotices(), await isWhole()]).toEqual([['En una semana o menos se borran tus datos'], [true, 1]]);
  await age('week', 8 * 24);
  await watch();
  expect(await openNotices()).toEqual(['Último aviso: tus datos se van a borrar']);
  expect(await isWhole()).toEqual([true, 1]); // told a moment ago
  expect((await keep()).status).toBe(200); // so there still is time
  await ripen();
  await askedBy(null);
  expect(await isWhole()).toEqual([true, 1]);
  expect(await reason(run(sql`select erase_organization(${company.id})`))).toBe('CLOSURE_WITHOUT_REQUESTER');
  await askedBy('user');
  expect(await isWhole()).toEqual([false, 0]);
});

test('a record of the erasing stays, only with the company, the dates and who asked, out of reach of the app', async () => {
  const person = await signIn(company, 'admin');
  await db.execute(sql`insert into user_settings (user_id, name) values (${person.userId}, 'Persona ficticia')`);
  vi.mocked(currentIdentity).mockResolvedValue(person);
  await close('Constructora ficticia');
  const record = async () => (await owner.execute(sql`select * from closed_accounts where id = ${company.id}`)).rows;
  expect(await record()).toEqual([]);
  await ripen(person.userId);
  await eraseClosedAccounts();
  expect(await exists(company.id)).toBe(false);
  expect(await record()).toEqual([{ id: company.id, name: 'Constructora ficticia', requested_at: expect.any(String), requested_by: person.userId, requested_by_name: 'Persona ficticia', requested_by_email: `${person.userId}@ejemplo.test`, erased_at: expect.any(String), files_erased_at: null }]);
  expect((await db.execute(sql`select 1 from closed_accounts`)).rows).toEqual([]);
  expect(await reason(db.execute(sql`insert into closed_accounts (id, name, requested_at, requested_by) values (${randomUUID()}, 'Inventada', now(), 'user')`))).toContain('row-level security');
  expect([(await db.execute(sql`delete from closed_accounts`)).rowCount, (await record()).length]).toEqual([0, 1]);
});

test('who changes their mind while the time ends does not cancel an erasing that may have started', async () => {
  await ripen();
  await age('last', 24 - 1 / 3600); // a second is left
  let late: ReturnType<typeof keep>;
  await owner.transaction(async (tx) => {
    await tx.execute(sql`select 1 from organizations where id = ${company.id} for update`);
    late = keep(); // it starts on time and waits
    await new Promise((resolve) => setTimeout(resolve, 1_500));
  });
  expect((await late!).status).toBe(409);
});

test('with the erasing off nothing promises a date, and it can be cancelled whenever they want', async () => {
  expect(await state()).toEqual({ closes_at: null, erases_at: null, can_cancel: true, must_ask_again: false, is_erasing: false, has_started: false });
  const { body } = await close('Constructora ficticia');
  expect(body).toMatchObject({ closes_at: expect.any(String), erases_at: null, can_cancel: true, is_erasing: false });
  await goBack(60);
  await watch();
  const notices = await run(sql`select title, body from notifications where type = 'account' and resolved_at is null`);
  expect(notices).toEqual([{ title: 'Se pidió cerrar la cuenta', body: expect.stringContaining('Por ahora no se borra nada') }]);
  expect(JSON.stringify(notices)).not.toMatch(/Desde el|20\d\d/);
  expect((await keep()).status).toBe(200);
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', 'on');
  const { body: on } = await close('Constructora ficticia');
  expect([on.is_erasing, (Date.parse(on.erases_at) - Date.now()) / 86_400_000]).toEqual([true, expect.closeTo(30, 1)]);
  expect((await run(sql`select summary from audit_log where action = 'organization.close' order by created_at desc limit 1`))[0]!.summary).toContain('En 30 días se borran todos los datos.');
  expect((await run(sql`select body from notifications where type = 'account' and resolved_at is null`))[0]!.body).toContain('Desde el ');
  await as('resident');
  expect((await STATE(new Request('https://app.test/'))).status).toBe(403);
});

test('the erasing does not turn on while something is missing from the copy', async () => {
  await ripen();
  missing.push('cotizaciones');
  await eraseClosedAccounts();
  expect([await exists(company.id), (await state()).is_erasing]).toEqual([true, false]);
  missing.length = 0;
  await eraseClosedAccounts();
  expect(await exists(company.id)).toBe(false);
});

test('turned off and on again, the notices start again with their full lead', async () => {
  await ripen();
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', '');
  await watch();
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', 'on');
  await eraseClosedAccounts();
  await watch();
  expect([await exists(company.id), await openNotices()]).toEqual([true, ['En una semana o menos se borran tus datos']]);
  expect((Date.parse((await state()).erases_at) - Date.now()) / 86_400_000).toBeCloseTo(7, 1);
});

test('a closing of nobody knows who warns of no erasing, and asking again starts a new term', async () => {
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', 'on');
  await goBack(40);
  await askedBy(null);
  await watch();
  expect(await openNotices()).toEqual(['Se pidió cerrar la cuenta']);
  expect(await state()).toMatchObject({ erases_at: null, must_ask_again: true, can_cancel: true });
  const person = await signIn(company, 'admin');
  vi.mocked(currentIdentity).mockResolvedValue(person);
  const { body } = await close('Constructora ficticia');
  expect((Date.parse(body.erases_at) - Date.now()) / 86_400_000).toBeCloseTo(30, 1);
  expect(body.must_ask_again).toBe(false);
  expect(await run(sql`select closure_requested_by as who from organizations where id = ${company.id}`)).toEqual([{ who: person.userId }]);
});

test('files that stay after the company is gone are erased later, for a day', async () => {
  await ripen();
  const real = fileServices();
  let turns = 0;
  const failing = { ...real, storage: { ...real.storage, eraseAll: async (id: string) => { turns += 1; if (turns > 1) throw new Error('503'); await real.storage.eraseAll(id); await real.storage.write(`files/${id}/late`, new Uint8Array([1]), 'image/jpeg'); } } };
  await eraseClosedAccounts(failing);
  expect([await exists(company.id), await files.countVersions(company.id)]).toEqual([false, 1]);
  await eraseClosedAccounts();
  expect(await files.countVersions(company.id)).toBe(0);
  await files.storage.write(`files/${company.id}/later`, new Uint8Array([1]), 'image/jpeg'); // an upload that was on its way
  await eraseClosedAccounts();
  expect(await files.countVersions(company.id)).toBe(0);
  const done = async () => (await owner.execute(sql`select files_erased_at is not null as done from closed_accounts where id = ${company.id}`)).rows[0]!.done;
  await db.execute(sql`select files_erased(${company.id})`);
  expect(await done()).toBe(false); // not before a day, whoever says so
  await owner.execute(sql`update closed_accounts set erased_at = now() - interval '25 hours' where id = ${company.id}`);
  await eraseClosedAccounts();
  expect(await done()).toBe(true);
});

test('with the erasing off again, the files of a company already erased are still looked for, and no other is erased', async () => {
  await ripen();
  await eraseClosedAccounts();
  const other = await createCompany(db);
  await owner.execute(sql`update organizations set closure_requested_at = now() - interval '60 days', closure_requested_by = 'user', erasure_started_at = now() where id = ${other.id}`);
  for (const { id } of [company, other]) await files.storage.write(`files/${id}/late`, new Uint8Array([1]), 'image/jpeg');
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', '');
  await eraseClosedAccounts();
  expect([await files.countVersions(company.id), await files.countVersions(other.id), await exists(other.id)]).toEqual([0, 1, true]);
  await owner.execute(sql`update organizations set erasure_started_at = null, closure_requested_at = null, closure_requested_by = null where id = ${other.id}`);
});

test('once the erasing began nobody cancels it, even with the switch off, and it goes on when it is on', async () => {
  const admin = await signIn(company, 'admin');
  await db.execute(sql`insert into auth_users (id, name, email, email_verified, phone, terms_version, terms_accepted_at) values (${admin.userId}, 'Persona ficticia', ${`${admin.userId}@ejemplo.test`}, true, '7715550100', '1', now())`);
  const hasAccount = async () => (await db.execute(sql`select 1 from auth_users where id = ${admin.userId}`)).rows.length === 1;
  await ripen();
  const real = fileServices();
  await eraseClosedAccounts({ ...real, storage: { ...real.storage, eraseAll: async (id: string) => { await real.storage.eraseAll(id); throw new Error('crash'); } } });
  expect(await exists(company.id)).toBe(true);
  expect(await hasAccount()).toBe(true); // the people wait for the files
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', '');
  expect((await keep()).status).toBe(409);
  expect(await state()).toMatchObject({ can_cancel: false, erases_at: null, has_started: true });
  await watch();
  expect(await openNotices()).toEqual(['El borrado de los datos ya empezó']);
  await eraseClosedAccounts();
  expect(await exists(company.id)).toBe(true);
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', 'on');
  await eraseClosedAccounts();
  expect(await exists(company.id)).toBe(false);
  expect(await hasAccount()).toBe(false);
});

test('a copy that failed does not count for the day, and one that is gone does not start again for free', async () => {
  const left = async () => (await (await LAST(new Request('https://app.test/'))).json()).left_today;
  const failed = randomUUID();
  await ask(failed);
  await run(sql`update pgboss.job set state = 'failed' where data ->> 'exportId' = ${failed}`);
  expect(await left()).toBe(3);
  const gone = randomUUID();
  await ask(gone);
  await run(sql`update pgboss.job set state = 'completed' where data ->> 'exportId' = ${gone}`);
  expect(await left()).toBe(2);
  expect((await ask(gone)).body.error?.code).toBe('NOT_FOUND');
  for (let i = 0; i < 2; i += 1) expect((await ask(randomUUID())).status).toBe(202);
  expect([(await ask(randomUUID())).status, (await ask(failed)).status]).toEqual([429, 429]); // nor does the failed one jump the limit
  expect(await run(sql`select 1 from pgboss.job where data ->> 'exportId' in (${gone}, ${failed}) and state = 'created'`)).toEqual([]);
});
