import { z } from 'zod';
import { AppError } from '@/core/shared/errors';

// What a rule says when it has no text of its own. The library answers in English, and people read these messages.
z.config({ localeError: ({ input }) => (input === undefined || input === null || input === '' ? 'Falta este dato.' : 'Revisa este dato.') });

/** The input with its final format, or an error that says what to do in each field: its first problem. */
export function readFields<T extends z.ZodType>(schema: T, input: unknown, message: string): z.infer<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const { path, message: help } of parsed.error.issues) fields[path.join('.')] ??= help;
    throw new AppError('VALIDATION_FAILED', message, fields);
  }
  return parsed.data;
}

/** A text that a function of the core turns into its final format. */
export const parsed = (parse: (text: string) => string | undefined, message: string) =>
  z.string(message).transform((text, context) => parse(text) ?? (context.addIssue({ code: 'custom', message }), z.NEVER));
/** An empty optional field of a form is no value. */
export const optional = <T extends z.ZodType>(schema: T) => z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? null : value), schema.nullable());
export const text = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres.`);
export const requiredText = (max: number) => z.string('Escribe este dato.').trim().min(2, 'Escribe al menos 2 letras.').max(max, `Máximo ${max} caracteres.`);
/** A decimal text such as "12.5", without the zeros that add nothing. */
export const decimal = (decimals: number, message: string) =>
  parsed((value) => (new RegExp(`^\\d{1,8}(\\.\\d{1,${decimals}})?$`).test(value) ? value.replace(/^0+(?=\d)/, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '') : undefined), message);
