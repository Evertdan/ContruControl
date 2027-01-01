import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { addDays, daysBetween } from '@/core/shared/dates';
import { AppError } from '@/core/shared/errors';
import { authorize, authorizeProject } from '@/core/shared/permissions';
import { listPeriod, missingDays } from '@/db/attendance';
import { database, type Database } from '@/db/client';
import { listCrew } from '@/db/employees';
import { findProject } from '@/db/projects';
import { withOrganization } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { getEmployee } from './employees';
import { warned, warningsOf } from './labor-warnings';

const invalid = 'Elige las fechas.';
const date = z.iso.date(invalid).refine((day) => day >= '2000-01-01', invalid);
const span = { from: date, to: date };
function readSpan<Shape extends z.ZodRawShape>(shape: Shape, query: URLSearchParams) {
  const asked = readFields(z.object({ ...span, ...shape }), Object.fromEntries(query), invalid) as { from: string; to: string } & z.infer<z.ZodObject<Shape>>;
  const days = daysBetween(asked.from, asked.to) + 1;
  if (days < 1 || days > 31) throw new AppError('VALIDATION_FAILED', invalid, { to: 'Elige un periodo de hasta 31 días.' });
  return { ...asked, days: Array.from({ length: days }, (_, i) => addDays(asked.from, i)) };
}

/** Everybody in the lists of a project between two dates, the days when they are in no list and what goes over the limits of the law. */
export async function getWeek(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const { project_id: projectId, from, to, days } = readSpan({ project_id: z.uuid('Elige una obra.').toLowerCase() }, query);
  authorizeProject(person, 'attendance.read', projectId);
  return withOrganization(db, person.organizationId, async (tx) => {
    await findProject(tx, projectId);
    const [saved, missing] = [await listPeriod(tx, { projectId, from, to }), await missingDays(tx, { projectId, from, to })];
    // Somebody who already left, and was never in a list, only appears among the missing.
    const workers = new Map([...missing, ...saved].map(({ employee_id, name, category }) => [employee_id, { employee_id, name, category }]));
    for (const { id, name, category, assigned } of await listCrew(tx, projectId)) if (assigned) workers.set(id, { employee_id: id, name, category });
    const employees = [...workers.values()].sort((a, b) => a.name.localeCompare(b.name, 'es')).map((worker) => {
      const mine = <T extends { employee_id: string }>(all: T[]) => all.filter(({ employee_id }) => employee_id === worker.employee_id);
      return { ...worker, days: mine(saved).map(({ work_date, id, version, day_fraction, overtime_hours, is_paid, is_holiday }) => ({ date: work_date, id, version, day_fraction, overtime_hours, is_paid, is_holiday })), missing: mine(missing).map(({ day }) => day) };
    });
    const warnings = await warningsOf(tx, person.organizationId, saved.map(({ work_date, ...one }) => ({ ...one, date: work_date })));
    return { project_id: projectId, days, employees: warned(employees, warnings) };
  });
}

/** The days of a worker in the projects that this person can see, with their totals. */
export async function getWorkerDays(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const { employee_id, from, to } = readSpan({ employee_id: z.uuid().toLowerCase() }, query);
  const everywhere = authorize(person, 'attendance.read') === 'organization';
  const { name, work_hours } = await getEmployee(person, employee_id, db);
  const saved = await withOrganization(db, person.organizationId, (tx) => listPeriod(tx, { employeeId: employee_id, projectIds: everywhere ? undefined : person.projectIds, from, to }));
  const count = (fraction: string) => saved.filter(({ day_fraction }) => day_fraction === fraction).length;
  const holidays = saved.filter((one) => one.is_holiday);
  const unworked = holidays.filter(({ day_fraction }) => day_fraction === '0').length;
  return {
    employee_id, name, work_hours, from, to,
    // Hours have at most two decimals, so they are added as hundredths.
    totals: { full_days: count('1'), half_days: count('0.5'), absences: count('0') - unworked, /** By date: two projects can have the same one. */ holidays: new Set(holidays.map(({ work_date }) => work_date)).size, overtime_hours: String(saved.reduce((all, one) => all + Math.round(Number(one.overtime_hours) * 100), 0) / 100) },
    days: saved.map(({ work_date, project_id, project_name, day_fraction, overtime_hours, entry_time, exit_time, is_holiday }) => ({ date: work_date, project_id, project_name, day_fraction, overtime_hours, entry_time, exit_time, is_holiday })),
  };
}
