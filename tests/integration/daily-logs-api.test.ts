import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as READ, PATCH } from '@/app/api/daily-logs/[id]/route';
import { PUT as SAVE_LIST } from '@/app/api/attendance/route';
import { POST } from '@/app/api/daily-logs/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let ana = '';
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  ana = randomUUID();
  await run(sql`insert into employees (id, organization_id, created_by, name, category, daily_wage_cents) values (${ana}, ${company.id}, 'user', 'Ana', 'Fierrero', 43210)`);
  await as('resident');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects: string[] = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const answerOf = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const json = (body: object) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const activity = (description = 'Colado de losa', fields = {}) => ({ id: randomUUID(), kind: 'activity', description, payload: { progress: '0.5', location: 'Zona A', result: 'advanced' }, ...fields });
const capture = (fields: object = {}) => ({ id: randomUUID(), project_id: company.project, log_date: '2026-01-27', weather: 'sunny', entries: [activity()], ...fields });
const save = async (body: object) => answerOf(await POST(new Request('https://app.test/', json(body))));
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const edit = async (id: string, body: object) => answerOf(await PATCH(new Request('https://app.test/', json(body)), context(id)));
const read = async (id: string) => answerOf(await READ(new Request('https://app.test/'), context(id)));

test('a log keeps every kind of entry and takes its people from the list of the day', async () => {
  await run(sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, daily_wage_cents) values (${randomUUID()}, ${company.id}, 'user', ${ana}, ${company.project}, '2026-01-27', 0.5, 43210)`);
  const entries = [
    activity(),
    { id: randomUUID(), kind: 'material', description: 'Cemento', payload: { quantity: '50', unit: 'bulto' } },
    { id: randomUUID(), kind: 'incident', description: 'Falla en bomba', payload: { type: 'technical', resolved: true, resolution: 'Se cambió' } },
    { id: randomUUID(), kind: 'decision', description: 'Cambio de proveedor', payload: {} },
    { id: randomUUID(), kind: 'person', payload: { employee_id: ana } },
  ];
  const asked = capture({ weather: 'extreme', entries });
  const { status, body } = await save(asked);
  expect([status, body.workers_present, body.weather, body.status]).toEqual([201, 1, 'extreme', 'draft']);
  expect(body.entries.map(({ kind, description }: { kind: string; description: string }) => [kind, description])).toEqual([['activity', 'Colado de losa'], ['material', 'Cemento'], ['incident', 'Falla en bomba'], ['decision', 'Cambio de proveedor'], ['person', 'Ana']]);
  // The phone did not hear the answer and sends it again.
  const again = await save(asked);
  expect([again.status, again.body]).toEqual([200, body]);
  expect(await run(sql`select summary from audit_log where entity_type = 'daily_log'`)).toEqual([{ summary: 'Abrió la bitácora del 27 ene 2026. Registros: agregó 5.' }]);
  expect(JSON.stringify(body)).not.toContain('43210');
});

test('an open log follows the list of its day until somebody writes another number or it is closed', async () => {
  await run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id, created_at) values (${randomUUID()}, ${company.id}, 'user', ${ana}, ${company.project}, '2026-01-05')`);
  let version: number | null = null;
  const list = async (day_fraction: string) => { const answer = await answerOf(await SAVE_LIST(new Request('https://app.test/', json({ project_id: company.project, date: '2026-01-27', reason: version ? 'Llegó tarde' : null, entries: [{ employee_id: ana, version, day_fraction }] })))); expect(answer.status).toBe(200); version = answer.body.employees[0].saved.version; };
  const people = async (id: string) => (await read(id)).body.workers_present;
  const [{ body: first }, { body: written }] = [await save(capture()), await save(capture({ type: 'incident', workers_present: 7 }))];
  expect(await people(first.id)).toBe(0);
  await list('1');
  expect([await people(first.id), await people(written.id)]).toEqual([1, 7]);
  await list('0');
  expect(await people(first.id)).toBe(0);
  await run(sql`update daily_logs set status = 'closed', closed_at = now(), closed_by = 'user' where id = ${first.id}`);
  await list('0.5');
  expect(await people(first.id)).toBe(0);
});

test('two people who capture the same day keep all their entries, also at the same time', async () => {
  const [mine, theirs] = [capture({ entries: [activity('Mía')] }), capture({ entries: [activity('Suya'), { id: randomUUID(), kind: 'person', payload: { employee_id: ana } }] })];
  const both = await Promise.all([save(mine), save(theirs)]);
  expect(both.map(({ status }) => status).sort()).toEqual([200, 201]);
  expect(both[0].body.id).toBe(both[1].body.id);
  await save(capture({ entries: [{ id: randomUUID(), kind: 'person', payload: { employee_id: ana } }] }));
  const { body } = await read(both[0].body.id);
  expect(body.entries.map(({ description }: { description: string }) => description).sort()).toEqual(['Ana', 'Mía', 'Suya']);
  // Somebody taken out and added again in the same capture stays.
  const before = body.entries.find(({ kind }: { kind: string }) => kind === 'person');
  const twice = [randomUUID(), randomUUID()].map((id) => ({ id, kind: 'person', payload: { employee_id: ana } }));
  const swap = await edit(body.id, { entries: twice, removed: [{ id: before.id, version: 1 }] });
  expect(swap.body.entries.filter(({ kind }: { kind: string }) => kind === 'person')).toHaveLength(1);
  expect([(await save(capture({ type: 'visit' }))).status, (await save(capture({ type: 'visit' }))).status]).toEqual([201, 201]);
});

test('the same data changed by two people asks which one stays, and saves nothing until then', async () => {
  const { body: first } = await save(capture({ workers_present: 7 }));
  // Whoever only adds an entry does not touch the rest.
  expect((await edit(first.id, { version: 1, entries: [] })).body).toMatchObject({ weather: 'sunny', workers_present: 7 });
  const rainy = capture({ weather: 'rainy', entries: [activity('Otra')] });
  const clash = await save(rainy);
  expect([clash.status, clash.body.error.code, clash.body.error.current.weather]).toEqual([409, 'VERSION_CONFLICT', 'sunny']);
  expect((await read(first.id)).body.entries).toHaveLength(1);
  const chosen = await save({ ...rainy, version: first.version });
  expect([chosen.status, chosen.body.weather, chosen.body.entries.length]).toEqual([200, 'rainy', 2]);
  const [one] = first.entries;
  const change = (description: string, version: number) => edit(first.id, { version: null, weather: 'rainy', entries: [{ id: one.id, kind: one.kind, payload: one.payload, description, version }] });
  expect((await change('Colado terminado', 1)).status).toBe(200);
  expect((await change('Colado a medias', 1)).status).toBe(409);
  expect((await edit(first.id, { weather: 'rainy', removed: [{ id: one.id, version: 1 }] })).status).toBe(409);
  expect((await edit(first.id, { weather: 'rainy', removed: [{ id: one.id, version: 2 }] })).body.entries).toHaveLength(1);
  expect(JSON.stringify(await run(sql`select changes from audit_log where entity_type = 'daily_log' order by created_at desc limit 1`))).toContain('Colado terminado');
});

test('a conflict says who changed each thing last and when, and only what is known', async () => {
  const named = async (role: Role, name: string) => { await as(role); await run(sql`update team_members set name = ${name} where user_id = (select user_id from team_members order by created_at desc limit 1)`); };
  const at = async (table: string) => (await run(sql`select to_char(updated_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at from ${sql.identifier(table)}`))[0]!.at;
  const list = async (day_fraction: string, version: number | null) => expect((await SAVE_LIST(new Request('https://app.test/', json({ project_id: company.project, date: '2026-01-27', reason: 'Llegó tarde', entries: [{ employee_id: ana, version, day_fraction }] })))).status).toBe(200);
  await run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id, created_at) values (${randomUUID()}, ${company.id}, 'user', ${ana}, ${company.project}, '2026-01-05')`);
  await named('resident', 'Luis');
  const { body: log } = await save(capture({ workers_present: 7 }));
  const { version: _, created_by: __, author: ___, ...one } = log.entries[0];
  const entry = (description: string, version: number) => ({ ...one, description, version });
  const clash = async () => { const { status, body } = await edit(log.id, { version: null, weather: 'extreme', workers_present: 9, entries: [entry('Otra', 99)] }); expect([status, body.error.code]).toEqual([409, 'VERSION_CONFLICT']); return body.error.current.authors; };
  const wrote = { weather: { name: 'Luis', at: await at('daily_logs') }, workers_present: { name: 'Luis', at: await at('daily_logs') }, [one.id]: { name: 'Luis', at: await at('daily_log_entries') } };
  await named('manager', 'María');
  expect(await clash()).toEqual(wrote);
  expect((await edit(log.id, { entries: [entry('Colado listo', 1)] })).status).toBe(200);
  const entryBy = { [one.id]: { name: 'María', at: await at('daily_log_entries') } };
  expect(await clash()).toEqual({ ...wrote, ...entryBy });
  expect((await edit(log.id, { version: 1, weather: 'rainy', workers_present: 0 })).status).toBe(200);
  const general = { name: 'María', at: await at('daily_logs') };
  await named('admin', 'Eva');
  expect(await clash()).toEqual({ weather: general, workers_present: general, ...entryBy });
  // The list of the day moved the number: nobody wrote it, also when it comes back to what María wrote.
  await list('1', null);
  expect(await clash()).toEqual({ weather: general, ...entryBy });
  await list('0', 1);
  expect(await clash()).toEqual({ weather: general, ...entryBy });
  // What changed without leaving a trace has no author.
  await run(sql`update daily_log_entries set description = 'Sin rastro'`);
  expect(await clash()).toEqual({ weather: general });
  const stranger = async () => { const { status, body } = await edit(log.id, { version: null, weather: 'extreme' }); expect([status, JSON.stringify(body).includes('María')]).toEqual([404, false]); };
  await as('resident', []);
  await stranger();
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(await createCompany(db), 'admin'));
  await stranger();
});

test('a closed log answers with what it has, and the same capture again is not an error', async () => {
  const asked = capture();
  const { body } = await save(asked);
  await run(sql`update daily_logs set status = 'closed', closed_at = now(), closed_by = 'user' where id = ${body.id}`);
  expect((await save(asked)).status).toBe(200);
  const late = await save(capture());
  expect([late.status, late.body.error.code, late.body.error.current.entries.length]).toEqual([409, 'DAILY_LOG_CLOSED', 1]);
});

test('each person reaches the logs of their projects, and the accountant none', async () => {
  const { body } = await save(capture());
  await as('resident', []);
  expect([(await read(body.id)).status, (await edit(body.id, { weather: 'rainy', version: 1 })).status, (await save(capture())).status]).toEqual([404, 404, 404]);
  await as('accountant', []);
  expect([(await read(body.id)).status, (await save(capture())).status]).toEqual([403, 403]);
});

test('what makes no sense is explained', async () => {
  const wrong = [
    { weather: undefined }, { log_date: '2999-01-01' }, { workers_present: -1 }, { type: 'monthly' }, { entries: [activity('no', {})] }, { entries: [activity('Colado', { payload: { progress: '1.5' } })] },
    { entries: [{ id: randomUUID(), kind: 'incident', description: 'Caída', payload: { type: 'otro' } }] }, { entries: [{ id: randomUUID(), kind: 'person', payload: { employee_id: randomUUID() } }] },
    { entries: [{ id: randomUUID(), kind: 'material', description: 'Cemento', payload: { quantity: '1', unit: 'bulto', material_id: ana } }] },
    { entries: [{ id: randomUUID(), kind: 'material', description: 'Cemento', payload: { quantity: '0', unit: 'bulto' } }] },
  ];
  for (const fields of wrong) expect((await save(capture(fields))).status).toBe(422);
  const { body } = await save(capture());
  expect((await save(capture({ id: body.id, log_date: '2026-01-26' }))).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  await run(sql`update projects set status = 'suspended', status_changed_at = '2026-01-21T18:00:00Z', status_reason = 'Lluvia' where id = ${company.project}`);
  expect([(await save(capture({ log_date: '2026-01-22' }))).status, (await save(capture({ log_date: '2026-01-20' }))).status]).toEqual([409, 201]);
});
