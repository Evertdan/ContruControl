import { z } from 'zod';
import { parsePhone, parseRfc } from '@/core/shared/contact';
import type { ClientFields } from '@/db/clients';

const parsed = (parse: (text: string) => string | undefined, message: string) =>
  z.string(message).transform((text, context) => parse(text) ?? (context.addIssue({ code: 'custom', message }), z.NEVER));
/** An empty optional field of a form is no value. */
const optional = <T extends z.ZodType>(schema: T) => z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? null : value), schema.nullable());
const text = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres.`);
const required = z.string('Escribe este dato.').trim().min(2, 'Escribe al menos 2 letras.').max(200, 'Máximo 200 caracteres.');

const main = { name: required, contact_name: required, phone: parsed(parsePhone, 'Escribe los 10 dígitos del teléfono.') };
const extra = z.object({
  email: optional(z.string().trim().toLowerCase().pipe(z.email('Revisa el correo.'))),
  address: optional(text(300)),
  city: optional(text(100)),
  rfc: optional(parsed(parseRfc, 'Revisa el RFC: 12 o 13 letras y números.')),
  notes: optional(text(500)),
});

export const newClient = z.preprocess(
  (input) => (typeof input === 'object' ? { ...Object.fromEntries(Object.keys(extra.shape).map((name) => [name, null])), ...input } : input),
  z.strictObject({ id: z.uuid().toLowerCase(), ...main, ...extra.shape }),
);
/** Every field is required, so what is not sent is never erased. */
export const clientChanges = z.strictObject({ version: z.int().positive(), ...main, ...extra.shape });
export const clientFields = Object.keys({ ...main, ...extra.shape }) as (keyof ClientFields)[];
