import { expect, test } from 'vitest';
import { dayProblem } from './attendance';

const day = (day_fraction: '0' | '0.5' | '1', overtime_hours = '0') => ({ day_fraction, overtime_hours });

test('a worker has at most one day among all the projects', () => {
  expect(dayProblem('Ana', day('1'), '0.5', true)).toBe('Ana ya tiene medio día en otra obra.');
  expect(dayProblem('Ana', day('0.5'), '1', true)).toBe('Ana ya tiene el día completo en otra obra.');
  for (const [fraction, elsewhere] of [['0.5', '0.5'], ['1', '0'], ['0', '1']] as const) expect(dayProblem('Ana', day(fraction), elsewhere, true)).toBeUndefined();
});

test('overtime needs a worked day and a worker who is paid for it', () => {
  expect(dayProblem('Ana', day('0', '2'), '0', true)).toBe('Marcaste falta a Ana. Quita las horas extra.');
  expect(dayProblem('Ana', day('1', '2'), '0', false)).toBe('Ana no cobra horas extra. Deja 0.');
  expect(dayProblem('Ana', day('0.5', '2'), '0', true)).toBeUndefined();
});

test('extra hours do not fit in a holiday that was not worked', () => {
  expect(dayProblem('Ana', { ...day('0', '2'), is_holiday: true }, '0', true)).toBe('Marcaste que Ana no trabajó el festivo. Quita las horas extra.');
  expect(dayProblem('Ana', { ...day('0.5', '2'), is_holiday: true }, '0.5', true)).toBeUndefined();
});
