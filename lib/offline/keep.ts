/**
 * What the server has already accepted, kept in the downloaded copy until the next download brings the
 * real records, which win. Without it, a capture would leave the screen if the signal goes right then.
 */
import { isSameEntry, isSamePerson } from '@/core/daily-logs/domain/daily-log';
import type { Entry as Mark } from '@/core/people/domain/attendance';
import type { Result } from '@/core/sync/domain/protocol';
import { approverOf, type Limits } from '../../core/shared/approval.ts';
import { todayIn } from '../../core/shared/dates.ts';
import type { SavedLog } from './daily-logs.ts';
import { type OwnExpense, spentThatDay } from './expenses.ts';
import type { Queued } from './queue.ts';
import { request, type Stores } from './store.ts';

type Applied = Extract<Result, { status: 'applied' }>['record'];
type Kept<Row = Record<string, unknown>> = { type: string; id: string; project: string; record: Row };
const get = <Row = object>(stores: Stores, type: string, id: string): Promise<Kept<Row> | undefined> => request(stores('records').get([type, id]));
const put = (stores: Stores, type: string, id: string, project: string, record: object) => request(stores('records').put({ type, id, project, record } satisfies Kept<object>));
const inProject = async <Row>(stores: Stores, type: string, project: string): Promise<Row[]> =>
  ((await request(stores('records').index('project').getAll(project))) as Kept<Row>[]).filter((one) => one.type === type).map(({ record }) => record);

/** The server names the day of a worker when it saves it. Until it comes down, it has this name. */
export const standInDay = (projectId: string, date: string, employeeId: string) => `local:${projectId}:${date}:${employeeId}`;

type Day = Mark & { id: string; work_date: string; version: number };
const marked = ({ day_fraction, overtime_hours, entry_time, exit_time, budget_category_id, is_holiday = false }: Mark) => JSON.stringify([day_fraction, Number(overtime_hours), entry_time, exit_time, budget_category_id, is_holiday]);

export async function keepList(stores: Stores, { payload }: Queued): Promise<void> {
  const { project_id, date, entries } = payload as unknown as { project_id: string; date: string; entries: Mark[] };
  const days = (await inProject<Day>(stores, 'attendance', project_id)).filter((one) => one.work_date === date);
  const crew = (await get<{ employees: { employee_id: string }[] }>(stores, 'crew', project_id))?.record.employees ?? [];
  for (const mark of entries) {
    const before = days.find((one) => one.employee_id === mark.employee_id);
    const seen = Math.max(before?.version ?? 0, mark.version ?? 0);
    // Like the server, which only counts a version when the day really changes. After comparing two lists
    // it may be the one that the server had, so it does not count: a version too low only asks again.
    const isChanged = seen === (before?.version ?? 0) && !(before && marked(before) === marked({ is_holiday: before.is_holiday, ...mark }));
    const id = before?.id ?? standInDay(project_id, date, mark.employee_id);
    await put(stores, 'attendance', id, project_id, { ...crew.find((one) => one.employee_id === mark.employee_id), is_paid: false, ...before, ...mark, id, project_id, work_date: date, version: isChanged ? seen + 1 : seen });
  }
}

type Change = { id: string; version: number | null; project_id: string; type: string; log_date: string; weather: string | null; workers_present: number | null; entries: (SavedLog['entries'][number])[]; removed: { id: string }[] };

export async function keepLog(stores: Stores, { payload }: Queued, saved: Applied): Promise<void> {
  const { project_id, type, log_date, version, weather, workers_present, entries, removed } = payload as unknown as Change;
  const before = (await get<SavedLog>(stores, 'daily_log', saved.id))?.record;
  // Nothing was downloaded and it says too little to show a log.
  if (!before && !weather) return;
  const all = new Map((before?.entries ?? []).filter(({ id }) => !removed.some((one) => one.id === id)).map((one) => [one.id, one]));
  for (const { version: _, ...one } of entries) {
    const old = all.get(one.id);
    if (old) all.set(one.id, isSameEntry(old, one) ? old : { ...old, ...one, version: old.version + 1 });
    else if (![...all.values()].some((other) => isSamePerson(one, other))) all.set(one.id, { ...one, version: 1, author: null });
  }
  // If this is not the version that the server changed, the next change goes with the old one, to be compared.
  const isWhole = saved.is_seen === true && (before?.version ?? null) === version;
  // A new log without a number takes the people of the list, like the server.
  const present = workers_present ?? before?.workers_present ?? (await inProject<{ work_date: string; day_fraction: string }>(stores, 'attendance', project_id)).filter((one) => one.work_date === log_date && one.day_fraction !== '0').length;
  await put(stores, 'daily_log', saved.id, project_id, {
    status: 'draft', ...before, id: saved.id, project_id, type, log_date, version: isWhole ? saved.version : before?.version,
    weather: weather ?? before?.weather, workers_present: present, entries: [...all.values()],
  });
}

export async function keepClosing(stores: Stores, saved: Applied): Promise<void> {
  const kept = await get<SavedLog>(stores, 'daily_log', saved.id);
  if (kept) await put(stores, 'daily_log', saved.id, kept.project, { ...kept.record, status: 'closed', folio: saved.folio });
}

export async function keepNote(stores: Stores, { payload, created_at }: Queued, saved: Applied): Promise<void> {
  const kept = await get<SavedLog>(stores, 'daily_log', saved.id);
  if (!kept) return;
  const notes = [...(kept.record.notes ?? []).filter(({ id }) => id !== payload.id), { id: payload.id, body: payload.body as string, created_at, author: null }];
  await put(stores, 'daily_log', saved.id, kept.project, { ...kept.record, status: 'closed', notes });
}

type Spent = { id: string; occurred_on: string; total_cents: number; project_id: string | null; created_by: string; status: string };

/** The phone does not know the role: over the limit it says that it waits, until the download says who approved it. */
export async function keepExpense(stores: Stores, { payload }: Queued, userId: string): Promise<void> {
  const expense = payload as unknown as Spent;
  const company = ((await request(stores('records').getAll(IDBKeyRange.bound(['company', ''], ['company', '\uffff'])))) as Kept<Limits & { timezone?: string }>[])[0]?.record;
  const own = (await inProject<OwnExpense & { created_by: string }>(stores, 'expense', expense.project_id ?? '')).filter((one) => one.id !== expense.id && one.created_by === userId);
  // What was downloaded before the zone was sent does not have it.
  const today = todayIn(company?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone, new Date());
  const approver = company ? approverOf(undefined, expense.total_cents, spentThatDay(own, expense.project_id, expense.occurred_on, today), company) : 'manager';
  await put(stores, 'expense', expense.id, expense.project_id ?? '', { ...expense, created_by: userId, status: approver ? 'pending' : 'approved', required_approver: approver, decision_reason: null });
}

export async function keepOrder(stores: Stores, { payload }: Queued, saved: Applied): Promise<void> {
  const kept = await get(stores, 'purchase_order', saved.id);
  await put(stores, 'purchase_order', saved.id, kept?.project ?? '', { status: 'draft', ...kept?.record, ...payload, version: saved.version });
}
