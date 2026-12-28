import { expect, test } from 'vitest';
import { roleTable } from './role-table';

test('the table says what the matrix allows, with the limit of the company', () => {
  expect(roleTable(20_000_00).map(({ label, reach }) => [label, reach.admin, reach.manager, reach.resident, reach.accountant])).toEqual([
    ['Ver costos y utilidad', true, expect.anything(), false, true],
    ['Crear cotizaciones', true, true, false, false],
    ['Registrar gastos', true, expect.anything(), 'Solo los suyos', true],
    ['Autorizar gastos', 'Sin límite', 'Hasta $20,000', false, false],
    ['Pasar lista y bitácora', true, 'Sus obras', 'Sus obras', false],
    ['Ver prenómina', true, 'Sus obras', false, true],
    ['Cambiar ajustes', true, false, false, false],
  ]);
});
