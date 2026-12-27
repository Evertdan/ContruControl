import { z } from 'zod';
import { parsePhone, parseRfc } from '@/core/shared/contact';
import type { ClientFields } from '@/db/clients';
import { optional, parsed, requiredText, text } from '@/lib/server/fields';

const main = { name: requiredText(200), contact_name: requiredText(200), phone: parsed(parsePhone, 'Escribe los 10 dígitos del teléfono.') };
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
