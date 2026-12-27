import { expect, test } from 'vitest';
import { roles } from '@/core/shared/permissions';
import { describeRole } from './describe-role';

const labels = (role: Parameters<typeof describeRole>[0], side: 'can' | 'cannot') => describeRole(role)[side].map(({ label, note }) => (note ? `${label}: ${note}` : label));

test('the resident reads what the design shows', () => {
  expect(labels('resident', 'can')).toEqual(['Pasar lista y bitácora: En sus obras', 'Registrar gastos: Solo ve los suyos', 'Crear y recibir pedidos: En sus obras', 'Crear estimaciones: Sin ver el costo']);
  expect(labels('resident', 'cannot').slice(0, 3)).toEqual(['Ver contrato, costos y utilidad', 'Ver sueldos', 'Usar el simulador']);
});

test('a line splits when the role can only do one part', () => {
  expect(labels('manager', 'can')).toContain('Crear pedidos: En sus obras');
  expect(labels('manager', 'cannot')).toContain('Recibir pedidos');
});

test('the manager approves up to a limit and the accountant closes the payroll', () => {
  expect(labels('manager', 'can')).toContain('Aprobar gastos y pedidos: Hasta su límite, en sus obras');
  expect(labels('accountant', 'can')).toContain('Cerrar la prenómina: En toda la empresa');
  expect(labels('accountant', 'cannot')).toContain('Pasar lista y bitácora');
});

test('the admin can do everything and every role answers about the same things', () => {
  expect(labels('admin', 'cannot')).toEqual([]);
  // A line may be split in parts, so each role is compared by the first word of what it reads.
  const words = (role: (typeof roles)[number]) => new Set([...describeRole(role).can, ...describeRole(role).cannot].map(({ label }) => label.split(' ')[0]));
  for (const role of roles) expect([...words('admin')].filter((word) => !words(role).has(word)), role).toEqual([]);
});
