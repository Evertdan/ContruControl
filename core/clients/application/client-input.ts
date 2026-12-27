import { z } from 'zod';
import { parsePhone, parseRfc } from '@/core/shared/contact';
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
const invalid = 'No pudimos leer esta lista. Vuelve a abrirla.';
/** What a list accepts in its address. */
export const clientQuery = z.object({
  archived: z.stringbool(invalid).default(false),
  q: text(100).default(''),
  balance: z.enum(['all', 'owed', 'overdue'], invalid).default('all'),
  projects: z.enum(['all', 'active', 'none'], invalid).default('all'),
  order: z.enum(['name', 'balance', 'recent'], invalid).default('name'),
});

/** Every field is required, so what is not sent is never erased. */
export const clientChanges = z.strictObject({ version: z.int().positive(), ...main, ...extra.shape });
