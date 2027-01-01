import { z } from 'zod';
import { parsePhone } from '@/core/shared/contact';
import { decimal, optional, parsed, requiredText, text } from '@/lib/server/fields';
import { initialCategories, workerStatuses, type WorkerKind, type WorkerStatus } from '../domain/worker';

const keys = <Key extends string>(object: Record<Key, unknown>) => Object.keys(object) as [Key];
const money = (missing: string) => z.int(missing).positive('Escribe un importe mayor a cero.').max(100_000_00, 'Revisa el importe: es demasiado grande.');
const fields = {
  name: requiredText(200),
  kind: z.enum(keys<WorkerKind>(initialCategories), 'Elige si es personal de obra o de oficina.'),
  category: requiredText(60).transform((name) => name.replace(/\s+/g, ' ')),
  daily_wage_cents: money('Escribe el sueldo por día.'),
  work_hours: decimal(2, 'Escribe las horas de jornada.'),
  lunch_hours: decimal(2, 'Escribe las horas de comida.'),
  /** An app from before 2027 sends it. Without it, the rate says it: only the lists of before still look at it. */
  pays_overtime: z.boolean().optional(),
  overtime_rate_cents: money('Escribe cuánto pagas por hora extra.').nullable(),
  phone: optional(parsed(parsePhone, 'Escribe los 10 dígitos del teléfono.')),
};
/** What the minimum wage depends on, apart from the zone of the company. */
const minimum = { wage_includes_rest: z.boolean('Elige una opción.').nullable(), trade: optional(text(60)) };

type Terms = { work_hours: string; lunch_hours: string; pays_overtime?: boolean | undefined; overtime_rate_cents: number | null };
function checkTerms({ work_hours, lunch_hours, pays_overtime, overtime_rate_cents }: Terms, context: z.RefinementCtx) {
  const say = (field: string, message: string) => context.addIssue({ code: 'custom', path: [field], message });
  if (Number(work_hours) <= 0 || Number(work_hours) + Number(lunch_hours) > 24) say('work_hours', 'Revisa la jornada: con la comida debe caber en un día.');
  if (pays_overtime && overtime_rate_cents === null) say('overtime_rate_cents', 'Escribe cuánto pagas por hora extra.');
}

const projectIds = z.array(z.uuid().toLowerCase()).max(50);
/** An unknown field is refused, so nobody can send a CURP, an NSS, a bank account or biometric data. */
export const newEmployee = z.strictObject({
  id: z.uuid().toLowerCase(), project_ids: projectIds.default([]), ...fields,
  kind: fields.kind.default('site'), work_hours: fields.work_hours.default('8'), lunch_hours: fields.lunch_hours.default('1'),
  overtime_rate_cents: fields.overtime_rate_cents.default(null), phone: fields.phone.default(null),
  wage_includes_rest: minimum.wage_includes_rest.default(null), trade: minimum.trade.default(null),
}).superRefine(checkTerms);

/** Every field is required, so what is not sent is never erased. */
export const employeeChanges = z.strictObject({
  version: z.int().positive(), ...fields,
  /** The first day of a new wage; without it, today. */
  wage_from: z.iso.date('Elige desde qué día.').optional(),
  // An app that was open before does not send them: they stay as they are.
  wage_includes_rest: minimum.wage_includes_rest.optional(), trade: minimum.trade.optional(),
}).superRefine(checkTerms);

/** Everybody who works in a project. */
export const crewChanges = z.strictObject({ version: z.int().positive(), employees: z.array(z.uuid().toLowerCase()).max(500) });
/** An app that was open before 0035 still sends why a worker is not available. It is not kept. */
const withoutHealth = (status: unknown) => (status === 'sick' || status === 'injured' ? 'unavailable' : status);
export const employeeStatus = z.strictObject({ status: z.preprocess(withoutHealth, z.enum(keys<WorkerStatus>(workerStatuses), 'Elige un estado.')), last_day: z.iso.date('Escribe el último día.').optional() });

const invalid = 'No pudimos leer esta lista. Vuelve a abrirla.';
export const employeeQuery = z.object({
  q: text(100).default(''),
  state: z.enum(['active', 'inactive'], invalid).default('active'),
  kind: fields.kind.optional(),
  project_id: z.uuid().toLowerCase().optional(),
});
