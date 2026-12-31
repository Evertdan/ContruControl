import { z } from 'zod';
import { taxKinds } from '@/core/shared/tax-kind';
import { optional, parsed, requiredText, text } from '@/lib/server/fields';

const days = 'Escribe de 1 a 730 días.';
export const projectName = text(200).min(3, 'Escribe al menos 3 letras.');
/** Where and when the work is done. A past date is fine: many start before using the app. */
export const workFields = {
  location: requiredText(300),
  start_date: z.iso.date('Elige la fecha de inicio.').refine((day) => day >= '2000-01-01', 'Revisa el año.'),
  execution_days: z.int(days).min(1, days).max(730, days),
};
export const projectMembers = z.array(z.uuid().toLowerCase()).max(100, 'Máximo 100 personas.').default([]);
const about = { name: projectName, ...workFields };
const notes = { description: optional(text(500)), payment_terms: optional(text(1000)) };
/** "0.3" is 30%. */
const rate = parsed((value) => (/^(0(\.\d{1,6})?|1(\.0{1,6})?)$/.test(value) ? value.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '') : undefined), 'Escribe un porcentaje de 0 a 100.');
const amount = 'Escribe el contrato sin IVA, mayor que cero.';

export const newProject = z.strictObject({
  id: z.uuid().toLowerCase(),
  client_id: z.uuid('Elige un cliente.').toLowerCase(),
  ...about,
  contract_cents: z.int(amount).positive(amount).max(100_000_000_000_00, 'Revisa el importe: es demasiado grande.'),
  advance_rate: rate.default('0'),
  tax_kind: z.enum(taxKinds, 'Elige el tipo de IVA.').default('general'),
  description: notes.description.default(null),
  payment_terms: notes.payment_terms.default(null),
  members: projectMembers,
});

/** Every field is required, so what is not sent is never erased. The amounts agreed with the client are not edited here. */
export const projectChanges = z.strictObject({ version: z.int().positive(), ...about, ...notes });

export const statusChange = z.strictObject({
  status: z.enum(['active', 'suspended', 'completed', 'cancelled'], 'Elige el nuevo estado.'),
  reason: text(500).min(3, 'Escribe el motivo.'),
});

const invalid = 'No pudimos leer esta lista. Vuelve a abrirla.';
export const projectQuery = z.object({
  q: text(100).default(''),
  status: z.enum(['all', 'active', 'suspended', 'completed', 'cancelled'], invalid).default('all'),
  client_id: z.uuid(invalid).optional(),
  order: z.enum(['recent', 'progress', 'value'], invalid).default('recent'),
});
