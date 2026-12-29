import { expect, test } from 'vitest';
import { z } from 'zod';
import type { AppError } from '@/core/shared/errors';
import { decimal, readFields } from './fields.ts';

test.each([['12.50', '12.5'], ['100', '100'], ['0.000', '0'], ['007.1', '7.1'], ['10.0', '10'], ['.5', undefined], ['1.2345', undefined], ['-1', undefined], ['1e3', undefined], ['123456789', undefined]])('decimal %s', (text, expected) => {
  expect(decimal(3, 'x').safeParse(text).data).toBe(expected);
});

test('nobody reads a message of the library, which is in English', () => {
  const form = z.strictObject({ project: z.uuid(), kind: z.enum(['a', 'b']), day: z.iso.date(), many: z.array(z.uuid()).max(1), own: z.uuid('Elige la obra.') });
  const read = (input: unknown) => { try { readFields(form, input, 'Revisa los datos.'); return {}; } catch (error) { return (error as AppError).fields; } };
  expect(read({ kind: null, day: '', many: ['x', 'y'], own: '' })).toEqual({
    project: 'Falta este dato.', kind: 'Falta este dato.', day: 'Falta este dato.', many: 'Revisa este dato.', own: 'Elige la obra.',
  });
  expect(Object.keys(read({})!)).toEqual(['project', 'kind', 'day', 'many', 'own']);
  expect(read({ project: 'x', kind: 'c', day: '2026-02-31', many: ['x'], own: 'x', extra: 1 })).toEqual({
    project: 'Revisa este dato.', kind: 'Revisa este dato.', day: 'Revisa este dato.', 'many.0': 'Revisa este dato.', own: 'Elige la obra.', '': 'Revisa este dato.',
  });
});

test('a field with two problems says the first one, which is what is missing', () => {
  const form = z.object({ start: z.iso.date('Elige la fecha de inicio.').refine((day) => day >= '2000-01-01', 'Revisa el año.') });
  const read = (start: string) => { try { readFields(form, { start }, 'x'); return undefined; } catch (error) { return (error as AppError).fields; } };
  expect(read('')).toEqual({ start: 'Elige la fecha de inicio.' });
  expect(read('1999-01-01')).toEqual({ start: 'Revisa el año.' });
});
