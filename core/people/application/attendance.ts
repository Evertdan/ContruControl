import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { formatDay } from '@/core/shared/dates';
import { AppError } from '@/core/shared/errors';
import { authorize, authorizeProject } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { addDay, changeDay, lastAuthors, listDay, lockEmployees, type DayFields, type ListedWorker, type SavedDay } from '@/db/attendance';
import { categories } from '@/db/budget';
import { database, type Database } from '@/db/client';
import { countPresent, followList } from '@/db/daily-logs';
import { findProject } from '@/db/projects';
import { findRecords } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { decimal, optional, readFields, text } from '@/lib/server/fields';
import { attendances, dayProblem, dayText, type DayFraction, firstLawDay, hasLaw, type OtherList } from '../domain/attendance';
import type { LaborWarning } from '../domain/labor';
import { warned, warningsOf } from './labor-warnings';

const invalid = 'Revisa el pase de lista.';
const uuid = z.uuid().toLowerCase();
const time = optional(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Escribe la hora, por ejemplo 07:00.')).default(null);
const list = {
  project_id: z.uuid('Elige una obra.').toLowerCase(),
  date: z.iso.date('Elige la fecha.').refine((day) => day >= '2000-01-01', 'Revisa la fecha.'),
};
const entry = z.strictObject({
  employee_id: uuid,
  /** The version that the person saw, or nothing when there was no list yet. */
  version: z.int().positive().nullable().default(null),
  day_fraction: z.enum(Object.keys(attendances) as [DayFraction], 'Elige completo, medio día o falta.'),
  overtime_hours: decimal(2, 'Escribe las horas extra.').refine((hours) => Number(hours) <= 16, 'Máximo 16 horas extra.').default('0'),
  entry_time: time, exit_time: time,
  budget_category_id: optional(uuid).default(null),
  /** An app from before 2027 does not send it: the day stays as it was. */
  is_holiday: z.boolean().optional(),
});
const savedList = z.strictObject({
  ...list,
  reason: optional(text(500).min(3, 'Escribe el motivo, de al menos 3 letras.')).default(null),
  entries: z.array(entry).min(1, 'Marca al menos a una persona.').max(500).refine((all) => new Set(all.map((one) => one.employee_id)).size === all.length, 'Hay una persona repetida.'),
});
export type DayList = { project_id: string; date: string; employees: ListedWorker[] };
type WarnedList = DayList & { employees: { warnings?: LaborWarning[] }[] };

const fieldsOf = ({ day_fraction, overtime_hours, entry_time, exit_time, budget_category_id, is_holiday }: DayFields): DayFields => ({ day_fraction, overtime_hours, entry_time, exit_time, budget_category_id, is_holiday });
const isSame = (one: DayFields, other: DayFields) => JSON.stringify(fieldsOf(one)) === JSON.stringify(fieldsOf(other));

/** By law, extra hours are paid to everybody, whatever the worker had before. */
async function readDay(tx: Transaction, projectId: string, date: string): Promise<DayList> {
  const employees = (await listDay(tx, { projectId, date })).map((one) => ({ ...one, pays_overtime: one.pays_overtime || hasLaw(date) }));
  return { project_id: projectId, date, employees };
}

/** What goes over the limits of the law is told, and never stops a list from being saved. */
export async function getDay(person: AuthContext, query: URLSearchParams, db: Database = database()): Promise<WarnedList> {
  const { project_id, date } = readFields(z.object(list), Object.fromEntries(query), 'Elige la obra y la fecha.');
  authorizeProject(person, 'attendance.read', project_id);
  return withOrganization(db, person.organizationId, async (tx) => {
    await findProject(tx, project_id);
    const day = await readDay(tx, project_id, date);
    const here = day.employees.flatMap(({ employee_id, saved }) => (saved ? [{ employee_id, date, day_fraction: saved.day_fraction, overtime_hours: saved.overtime_hours }] : []));
    return { ...day, employees: warned(day.employees, await warningsOf(tx, person.organizationId, here)) };
  });
}

/**
 * Saves the list of a project and day: everything or nothing. What is already the same is left alone, so
 * it can be sent again. When someone else saved something different, it answers with the current list to compare.
 */
export async function saveDay(person: AuthContext, input: unknown, db: Database = database(), deviceId?: string): Promise<DayList> {
  authorize(person, 'attendance.write');
  const { project_id: projectId, date, reason, entries } = readFields(savedList, input, invalid);
  authorizeProject(person, 'attendance.write', projectId);
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const project = await findProject(tx, projectId, true);
    const { today, stopped } = await companyDays(tx, organizationId, project.status_changed_at);
    if (date > today) throw new AppError('VALIDATION_FAILED', invalid, { date: 'La fecha no puede ser futura.' });
    if (project.status !== 'active' && (!stopped || date > stopped)) throw new AppError('INVALID_TRANSITION', 'Esta obra está detenida. Solo acepta listas hasta el día en que se detuvo.');
    await lockEmployees(tx, entries.map((one) => one.employee_id));
    const read = () => readDay(tx, projectId, date);
    const before = await read();
    const workers = new Map(before.employees.map((one) => [one.employee_id, one]));
    const missing = entries.find((one) => !workers.has(one.employee_id));
    if (missing) throw new AppError('VALIDATION_FAILED', invalid, { [missing.employee_id]: 'Esta persona no trabajaba en la obra ese día.' });
    const changed = entries.map((entry) => {
      const worker = workers.get(entry.employee_id)!;
      return { asked: { ...entry, is_holiday: entry.is_holiday ?? worker.saved?.is_holiday ?? false }, worker, saved: worker.saved };
    }).filter(({ asked, saved }) => !saved || !isSame(asked, saved));

    const paid = changed.find(({ saved }) => saved?.is_paid);
    if (paid) throw new AppError('ATTENDANCE_ALREADY_PAID', `Ese día de ${paid.worker.name} ya está en una prenómina cerrada. Ajústalo en la siguiente.`, undefined, before);
    // The queue of a phone goes in order, so it may send two lists in a row without knowing the version of the first. From anywhere else, even the same person compares.
    const stale = changed.filter(({ asked, saved }) => (saved?.version ?? null) !== asked.version);
    const authors = await lastAuthors(tx, stale.length > 0 ? changed.flatMap(({ saved }) => saved?.id ?? []) : []);
    const isMine = (id: string) => deviceId !== undefined && authors.get(id)?.user_id === userId && authors.get(id)?.device_id === deviceId;
    const others = { ...before, authors: Object.fromEntries(changed.flatMap(({ worker, saved }) => { const author = saved && authors.get(saved.id); return author ? [[worker.employee_id, { name: author.name, at: author.at }]] : []; })) } satisfies OtherList;
    if (stale.some(({ saved }) => !saved || !isMine(saved.id))) throw new AppError('VERSION_CONFLICT', 'Alguien más pasó lista ese día. Compara las dos listas.', undefined, others);
    const wrong = changed.flatMap(({ asked, worker, saved }) => { const problem = asked.is_holiday && !hasLaw(date) ? `«Festivo» solo se puede marcar desde el ${formatDay(firstLawDay)}. Quítalo de ${worker.name}.` : dayProblem(worker.name, asked, worker.elsewhere, worker.pays_overtime || Number(saved?.overtime_hours ?? 0) > 0); return problem ? [{ asked, worker, problem }] : []; });
    if (wrong.length > 0) {
      const exceeds = wrong.some(({ asked, worker }) => Number(asked.day_fraction) + Number(worker.elsewhere) > 1);
      throw new AppError(exceeds ? 'ATTENDANCE_EXCEEDS_DAY' : 'VALIDATION_FAILED', wrong[0]!.problem, Object.fromEntries(wrong.map(({ worker, problem }) => [worker.employee_id, problem])));
    }
    // Today the list is still being taken. A day that is over is corrected, and that needs a reason.
    if (date < today && !reason && changed.some(({ saved }) => saved)) throw new AppError('VALIDATION_FAILED', invalid, { reason: 'Escribe por qué corriges ese día.' });
    const lines = [...new Set(changed.flatMap(({ asked }) => asked.budget_category_id ?? []))];
    const known = new Set((await findRecords(tx, categories, lines)).filter((line) => line.project_id === projectId).map(({ id }) => id));
    if (lines.some((id) => !known.has(id))) throw new AppError('VALIDATION_FAILED', invalid, { budget_category_id: 'Elige una partida de esta obra.' });

    const values = (day: SavedDay | DayFields) => ({ ...fieldsOf(day) });
    const counted = await countPresent(tx, projectId, date);
    for (const { asked, worker, saved } of changed) {
      const day = fieldsOf(asked);
      const id = saved ? saved.id : await addDay(tx, { organizationId, userId, projectId, date }, worker.employee_id, day);
      if (saved) await changeDay(tx, id, day);
      await recordChange(tx, {
        organizationId, userId, projectId, action: 'attendance.write', entityType: 'attendance', entityId: id,
        summary: `${saved ? 'Corrigió la asistencia' : 'Pasó lista'} de ${worker.name} del ${formatDay(date)}: ${dayText(day)}.${saved && reason ? ` Motivo: ${reason}` : ''}`,
        before: saved ? values(saved) : undefined, after: values(day),
      });
    }
    await followList(tx, { projectId, date }, counted);
    return changed.length > 0 ? read() : before;
  });
}
