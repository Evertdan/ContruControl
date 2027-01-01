import { z } from 'zod';
import { parsePhone } from '@/core/shared/contact';
import { parsed, requiredText } from '@/lib/server/fields';

const email = z.string('Escribe tu correo.').trim().toLowerCase().pipe(z.email('Revisa el correo.').max(254, 'Revisa el correo.'));
const code = z.string().trim().regex(/^\d{6}$/, 'Escribe los 6 dígitos del código.');
const password = z.string('Escribe una contraseña.').min(8, 'Mínimo 8 caracteres, con mayúscula y número.').max(128, 'Máximo 128 caracteres.').regex(/^(?=.*\p{Lu})(?=.*\d)/su, 'Mínimo 8 caracteres, con mayúscula y número.');

export const signUpFields = z.strictObject({
  name: requiredText(120),
  email,
  phone: parsed(parsePhone, 'Escribe los 10 dígitos del teléfono.'),
  password,
  accept_terms: z.literal(true, 'Acepta los términos y el aviso de privacidad para crear tu cuenta.'),
  accept_promotions: z.boolean().default(false),
});
export const signInFields = z.strictObject({ email, password: z.string('Escribe tu contraseña.').min(1, 'Escribe tu contraseña.').max(128, 'Máximo 128 caracteres.') });
export const emailFields = z.strictObject({ email });
export const verifyFields = z.strictObject({ email, code });
export const codeFields = z.strictObject({ code });
export const passwordFields = z.strictObject({ password: z.string('Escribe tu contraseña.').min(1, 'Escribe tu contraseña.').max(128, 'Máximo 128 caracteres.') });
/** As the person writes it: with or without the dash, and in capitals if they want. */
const letters = z.string('Escribe el código.').transform((text) => text.toLowerCase().replace(/[^a-z\d]/g, '')).pipe(z.string().length(10, 'Escribe las 10 letras y números del código.')).transform((text) => `${text.slice(0, 5)}-${text.slice(5)}`);
export const recoveryFields = z.strictObject({ recovery_code: letters });
export const resetFields = z.strictObject({ email, code, password });
export const changePasswordFields = z
  .strictObject({ current_password: z.string('Escribe tu contraseña actual.').min(1, 'Escribe tu contraseña actual.').max(128, 'Máximo 128 caracteres.'), password })
  .refine((one) => one.password !== one.current_password, { path: ['password'], message: 'Elige una contraseña distinta de la actual.' });
