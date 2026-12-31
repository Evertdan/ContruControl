import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as getOne, PATCH } from '@/app/api/employees/[id]/route';
import { POST as statusPost } from '@/app/api/employees/[id]/status/route';
import { GET, POST } from '@/app/api/employees/route';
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
  await as('manager');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query)).then(({ rows }) => rows);
const read = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const send = (method: string, body: object) => new Request('https://app.test/', { method, body: JSON.stringify(body) });
const jose = { name: 'José Martínez', category: 'Oficial albañil', daily_wage_cents: 400_00, pays_overtime: true, overtime_rate_cents: 50_00, phone: '771 555 0121' };
const create = async (body: object = {}) => read(await POST(send('POST', { id: randomUUID(), ...jose, ...body })));
const open = async (id: string) => read(await getOne(new Request('https://app.test/'), on(id)));
const list = async (query = '') => (await read(await GET(new Request(`https://app.test/?${query}`)))).body;
const edit = async (id: string, body: object) => read(await PATCH(send('PATCH', body), on(id)));
const move = async (id: string, body: object) => read(await statusPost(send('POST', body), on(id)));
const assign = (id: string, project = company.project) => run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id) values (${randomUUID()}, ${company.id}, 'user', ${id}, ${project})`);
const attend = (id: string, day: string) => run(sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, daily_wage_cents) values (${randomUUID()}, ${company.id}, 'user', ${id}, ${company.project}, ${day}, 1, 40000)`);

test('a worker is registered once, with the wage, the overtime and the working day', async () => {
  const id = randomUUID();
  const first = await create({ id });
  const saved = { id, ...jose, kind: 'site', phone: '7715550121', work_hours: '8', lunch_hours: '1', wage_includes_rest: null, trade: null, status: 'active', terminated_on: null, version: 1, projects: [], wages: [{ starts_on: null, daily_wage_cents: 400_00, overtime_rate_cents: 50_00 }] };
  expect(first).toEqual({ status: 201, body: saved });
  expect(await create({ id })).toEqual({ status: 200, body: saved });
  expect((await create({ id, name: 'Otro' })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect((await create({ pays_overtime: false })).body).toMatchObject({ pays_overtime: false, overtime_rate_cents: null });
  // From 2027 nobody asks whether they are paid: the optional rate says what the lists of before need.
  const free = { pays_overtime: undefined, name: 'Hugo Ruiz' };
  expect((await create(free)).body).toMatchObject({ pays_overtime: true, overtime_rate_cents: 50_00 });
  expect((await create({ ...free, overtime_rate_cents: null })).body).toMatchObject({ pays_overtime: false, overtime_rate_cents: null });
  // The activity is read by people who cannot see wages.
  expect(await run(sql`select distinct summary from audit_log order by summary`)).toEqual(['Hugo Ruiz', 'José Martínez'].map((name) => ({ summary: `Registró a ${name} en el personal.` })));
});

test('each wrong field says what to do, and sensitive data is refused', async () => {
  const { body } = await create({ name: 'J', category: '', daily_wage_cents: 0, phone: '12', work_hours: 'ocho' });
  expect(body.error.fields).toEqual({
    name: 'Escribe al menos 2 letras.', category: 'Escribe al menos 2 letras.', daily_wage_cents: 'Escribe un importe mayor a cero.', phone: 'Escribe los 10 dígitos del teléfono.', work_hours: 'Escribe las horas de jornada.',
  });
  expect((await create({ overtime_rate_cents: null })).body.error.fields).toEqual({ overtime_rate_cents: 'Escribe cuánto pagas por hora extra.' });
  for (const hours of [{ work_hours: '0' }, { work_hours: '23.5', lunch_hours: '1' }]) expect((await create(hours)).body.error.fields).toHaveProperty('work_hours');
  for (const field of ['curp', 'nss', 'bank_account', 'fingerprint']) expect((await create({ [field]: 'x' })).status).toBe(422);
});

test('a new wage does not change the days already worked', async () => {
  const { body: worker } = await create();
  await attend(worker.id, '2026-01-13');
  const { id, status: _s, terminated_on: _t, projects: _p, wages: _w, ...fields } = worker;
  const changed = await edit(id, { ...fields, daily_wage_cents: 450_00 });
  expect(changed).toMatchObject({ status: 200, body: { daily_wage_cents: 450_00, version: 2 } });
  expect(await run(sql`select daily_wage_cents::int as wage from attendance`)).toEqual([{ wage: 400_00 }]);
  expect(await edit(id, { ...fields, name: 'Tarde' })).toMatchObject({ status: 409, body: { error: { code: 'VERSION_CONFLICT', current: { daily_wage_cents: 450_00 } } } });
});

test('leaving needs the last day and keeps the history, and the worker can come back', async () => {
  const { id } = (await create()).body;
  await attend(id, '2026-01-20');
  expect((await move(id, { status: 'terminated' })).body.error.fields.last_day).toBe('Escribe el último día.');
  expect((await move(id, { status: 'terminated', last_day: '2999-01-01' })).body.error.fields.last_day).toBe('El último día no puede ser futuro.');
  expect((await move(id, { status: 'terminated', last_day: '2026-01-19' })).body.error.fields.last_day).toBe('José Martínez tiene pase de lista después de ese día. Corrige la fecha o la lista.');
  const gone = await move(id, { status: 'terminated', last_day: '2026-01-20' });
  expect(gone.body).toMatchObject({ status: 'terminated', terminated_on: '2026-01-20' });
  expect(await move(id, { status: 'terminated', last_day: '2026-01-20' })).toEqual(gone);
  expect([(await list()).data, (await list('state=inactive')).data.length]).toEqual([[], 1]);
  expect(await run(sql`select 1 as day from attendance`)).toHaveLength(1);
  expect((await move(id, { status: 'active' })).body).toMatchObject({ status: 'active', terminated_on: null });
  await move(id, { status: 'unavailable', last_day: '2026-01-20' });
  expect((await open(id)).body).toMatchObject({ status: 'unavailable', terminated_on: null });
  expect((await run(sql`select summary from audit_log order by created_at`)).map(({ summary }) => summary)).toEqual([
    'Registró a José Martínez en el personal.', 'Dio de baja a José Martínez.', 'Reingresó a José Martínez.', 'Cambió a José Martínez de activo a no disponible.',
  ]);
});

test('an app that was open before sends why, and only that the worker is not available is kept', async () => {
  for (const old of ['sick', 'injured']) {
    const { id } = (await create()).body;
    expect(await move(id, { status: old })).toMatchObject({ status: 200, body: { status: 'unavailable' } });
  }
  expect((await move((await create()).body.id, { status: 'ill' })).body.error.fields.status).toBe('Elige un estado.');
  await expect(run(sql`update employees set status = 'sick'`)).rejects.toThrow();
  expect(JSON.stringify(await run(sql`select summary, changes from audit_log`))).not.toMatch(/sick|injured|enferm|lesion/i);
});

test('the list searches, separates site and office, and offers the categories in use', async () => {
  const worker = (await create()).body;
  await create({ name: 'Ana Ruiz', kind: 'office', category: 'Auxiliar  contable' });
  await create({ name: 'miguel torres', category: 'Yesero' });
  await assign(worker.id);
  const names = async (query = '') => (await list(query)).data.map(({ name }: { name: string }) => name);
  expect(await names()).toEqual(['Ana Ruiz', 'José Martínez', 'miguel torres']);
  expect([await names('q=martinez'), await names('q=yeser'), await names('kind=office'), await names(`project_id=${company.project}`)]).toEqual([['José Martínez'], ['miguel torres'], ['Ana Ruiz'], ['José Martínez']]);
  await as('manager', []);
  expect(await names(`project_id=${company.project}`)).toEqual([]); // not even who is there
  await as('manager');
  const first = await list('limit=2');
  expect(first.counts).toEqual({ active: 3, inactive: 0 });
  expect(first.categories).toEqual({ site: ['Ayudante', 'Oficial albañil', 'Fierrero', 'Electricista', 'Maestro de obra', 'Yesero'], office: ['Auxiliar contable'] });
  expect(first.trades).toEqual(['mason']);
  expect(await names(`limit=2&cursor=${first.next_cursor}`)).toEqual(['miguel torres']);
  expect((await list('state=x')).error.code).toBe('VALIDATION_FAILED');
});

test('a resident sees only who is in their projects, without wages, and changes nothing', async () => {
  const [mine, other] = [(await create()).body, (await create({ name: 'Otro trabajador' })).body];
  await assign(mine.id);
  await as('resident');
  const { data, counts } = await list();
  expect([data.map(({ id }: { id: string }) => id), counts.active]).toEqual([[mine.id], 1]);
  for (const shown of [data[0], (await open(mine.id)).body]) {
    expect(shown).toMatchObject({ name: 'José Martínez', pays_overtime: true, projects: [{ id: company.project, name: 'Casa de prueba' }] });
    expect(Object.keys(shown).filter((name) => name.endsWith('_cents') || ['wages', 'wage_includes_rest', 'trade', 'warnings'].includes(name))).toEqual([]);
  }
  expect((await open(other.id)).status).toBe(404);
  expect([(await create()).status, (await edit(mine.id, {})).status, (await move(mine.id, { status: 'unavailable' })).status]).toEqual([403, 403, 403]);
  await as('accountant', []);
  expect((await open(other.id)).body.daily_wage_cents).toBe(400_00);
  expect((await create()).status).toBe(403);
  // A manager sees everybody, but only the names of their own projects.
  await as('manager', []);
  expect((await open(mine.id)).body).toMatchObject({ daily_wage_cents: 400_00, projects: [] });
  company = await createCompany(db);
  await as('admin');
  expect((await open(mine.id)).status).toBe(404);
});
