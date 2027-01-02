import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { asOf, authorize, authorizeProject, permissions, reaches, roles, type Action, type Role, type Scope } from './permissions.ts';

const guide = readFileSync('docs/07-permisos-y-seguridad.md', 'utf8');
const names: Record<string, Role> = { Admin: 'admin', Gerente: 'manager', Residente: 'resident', Contador: 'accountant' };
const rows = guide.split('## Matriz unificada')[1]!.split('\n## ')[0]!.split('\n').filter((line) => line.startsWith('| ') && !line.startsWith('| ---'))
  .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
const [header, ...matrix] = rows;

// Read action of each module of the matrix.
const reads: Record<string, Action> = {
  Dashboard: 'dashboard.read', Clientes: 'client.read', 'Catálogo de conceptos': 'concept.read', Cotizaciones: 'quote.read',
  Proyectos: 'project.read', Presupuesto: 'budget.read', Gastos: 'expense.read', 'Ingresos y cobranza': 'income.read',
  Personal: 'worker.read', 'Pase de lista': 'attendance.read', 'Prenómina y adelantos': 'payroll.read', Bitácoras: 'daily_log.read',
  Estimaciones: 'estimate.read', Proveedores: 'supplier.read', Pedidos: 'order.read', Inventario: 'inventory.read',
  Equipos: 'equipment.read', Simulador: 'simulator.use', 'Usuarios, empresa y plan': 'organization.read',
};

test('every module of the matrix is closed exactly to the roles the guide leaves out', () => {
  expect(matrix.map(([module]) => module).sort()).toEqual(Object.keys(reads).sort());
  for (const [module, ...cells] of matrix) {
    cells.forEach((cell, index) => {
      const closed = cell === 'Sin acceso' || cell === 'Solo perfil propio';
      expect(permissions[reads[module!]!][names[header![index + 1]!]!] === undefined, `${module}, ${header![index + 1]}: ${cell}`).toBe(closed);
    });
  }
});

// Reviewed by hand against the guide. A = all, a = assigned projects, o = own, - = not allowed.
//                              admin manager resident accountant
const reviewed = `
  dashboard.read                A a a A
  dashboard.read_money          A a - A
  client.read                   A A - A
  client.write                  A A - -
  concept.read                  A A - A
  concept.write                 A A - -
  quote.read                    A A - A
  quote.create                  A A - -
  quote.update                  A o - -
  project.read                  A a a A
  project.read_costs            A a - A
  project.create                A A - -
  project.update                A a - -
  budget.read                   A a a A
  budget.update                 A a - -
  expense.read                  A a o A
  expense.create                A a a A
  expense.update                A - - A
  expense.approve               A a - -
  expense.request_correction    A a - -
  expense.resubmit              A o o A
  income.read                   A a - A
  income.create                 A a - A
  income.update                 A - - A
  worker.read                   A A a A
  worker.read_wage              A A - A
  worker.write                  A A - -
  attendance.read               A a a A
  attendance.write              A a a -
  payroll.read                  A a - A
  payroll.write                 A - - A
  payroll.close                 A - - A
  daily_log.read                A a a -
  daily_log.create              A a a -
  daily_log.close               A a a -
  estimate.read                 A a a A
  estimate.create               A a a -
  estimate.update               A a o -
  estimate.send                 A a - -
  estimate.sign_paper           A - - -
  estimate.review               A a - -
  estimate.collect              A a - A
  supplier.read                 A A A A
  supplier.create               A A A -
  supplier.update               A A - -
  supplier.archive              A - - -
  product.read                  A A A A
  product.write                 A A A -
  product.update                A A - -
  product.lower_price           A A - -
  order.read                    A a a A
  order.create                  A a a -
  order.update                  A a o -
  order.share                   A a a -
  order.approve                 A a - -
  order.receive                 A a a -
  order.pay                     A - - A
  payable.read                  A - - A
  payable.cancel                A - - -
  material.read                 A A A A
  material.write                A A - -
  inventory.read                A a a A
  warehouse.write               A A - -
  inventory.move                A a a -
  inventory.adjust              A a - -
  equipment.read                A A a A
  equipment.read_costs          A A - A
  equipment.write               A A - -
  equipment.use                 A a a -
  equipment.use_without_project A - - -
  equipment.void_use            A - - -
  simulator.use                 A A - -
  simulator.write               A A - -
  profile.update                o o o o
  organization.read             A A - -
  organization.update           A - - -
  organization.export           A - - -
  organization.close            A - - -
  team.manage                   A - - -
`;
test('every action has the reviewed scope for each role, and none is missing', () => {
  const letter = { organization: 'A', assigned: 'a', own: 'o' };
  const actual = (Object.keys(permissions) as Action[]).map((action) => `${action} ${roles.map((role) => letter[permissions[action][role]!] ?? '-').join(' ')}`);
  expect(actual.sort()).toEqual(reviewed.trim().split('\n').map((line) => line.trim().replace(/ +/g, ' ')).sort());
});

test('nobody can delete a daily log', () => {
  expect(Object.keys(permissions).filter((name) => /delete/.test(name))).toEqual([]);
});

test('the resident reaches nothing that shows a cost, a wage or a margin', () => {
  const money = (Object.keys(permissions) as Action[]).filter((name) => /cost|wage|money|payroll|income|simulator|quote/.test(name));
  expect(money.length).toBeGreaterThan(5);
  for (const action of money) expect(permissions[action].resident, action).toBeUndefined();
});

test('authorize gives the scope, or refuses with the contract code', () => {
  expect(authorize({ role: 'resident' }, 'expense.read')).toBe<Scope>('own');
  expect(() => authorize({ role: 'resident' }, 'quote.read')).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
});

test('a project the person is not in does not exist for them', () => {
  const resident = { role: 'resident', projectIds: ['mine'] } as const;
  const person = { ...resident, projectIds: [...resident.projectIds] };
  expect(authorizeProject(person, 'daily_log.read', 'mine')).toBe('assigned');
  expect(() => authorizeProject(person, 'daily_log.read', 'other')).toThrow(expect.objectContaining({ code: 'NOT_FOUND', status: 404 }));
  expect(() => authorizeProject(person, 'expense.read', 'other')).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  expect(() => authorizeProject(person, 'quote.read', 'mine')).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
  expect(authorizeProject({ role: 'admin', projectIds: [] }, 'daily_log.read', 'other')).toBe('organization');
});

test('an action reaches a record by company, by project or by author', () => {
  const person = (role: Role) => ({ role, userId: 'me', projectIds: ['mine'] });
  const record = (projectId: string | null, createdBy = 'other') => ({ projectId, createdBy });
  expect(reaches(person('accountant'), 'expense.read', record('else'))).toBe(true);
  expect(reaches(person('manager'), 'expense.read', record('mine'))).toBe(true);
  expect(reaches(person('manager'), 'expense.read', record('else', 'me'))).toBe(false);
  expect(reaches(person('manager'), 'expense.read', record(null))).toBe(false);
  expect(reaches(person('resident'), 'expense.read', record(null, 'me'))).toBe(true);
  expect(reaches(person('resident'), 'expense.read', record(null))).toBe(false);
  expect(reaches(person('resident'), 'expense.read', record('mine', 'me'))).toBe(true);
  expect(reaches(person('resident'), 'expense.read', record('mine'))).toBe(false);
  expect(reaches(person('resident'), 'expense.read', record('else', 'me'))).toBe(false);
  expect(reaches(person('accountant'), 'daily_log.read', record('mine', 'me'))).toBe(false);
});

test('without a plan everything can be read and nothing changed', () => {
  const ended = { role: 'admin' as const, projectIds: ['p'], userId: 'u', readOnlySince: '2026-01-31T00:00:00Z' };
  const open = (Object.keys(permissions) as Action[]).filter((action) => { if (!permissions[action].admin) return false; try { return authorize(ended, action); } catch (error) { expect(error).toMatchObject({ code: 'SUBSCRIPTION_READ_ONLY', status: 402 }); return false; } });
  expect(open.filter((action) => !/\.read(_|$)/.test(action)).sort()).toEqual(['organization.close', 'organization.export', 'profile.update', 'simulator.use']);
  expect(open).toContain('expense.read');
  expect(() => authorize(ended, 'project.create')).toThrow('todavía no se puede contratar desde la app');
  expect(() => authorize({ ...ended, canHire: true }, 'project.create')).toThrow(/plan activo\. Un Admin puede verlo en Ajustes, en Plan y pago\.$/);
  expect([reaches(ended, 'expense.read', { projectId: 'p', createdBy: 'u' }), reaches(ended, 'expense.approve', { projectId: 'p', createdBy: 'u' })]).toEqual([true, false]);
  expect(() => authorize({ ...ended, role: 'accountant' }, 'project.create')).toThrow('Tu rol');
  const now = new Date('2026-02-01T00:00:00Z');
  expect([asOf(ended, '2026-01-30T12:00:00-06:00', now).readOnlySince, asOf(ended, '2026-01-31T00:00:00Z', now).readOnlySince, asOf(ended, undefined, now).readOnlySince]).toEqual([undefined, ended.readOnlySince, ended.readOnlySince]);
  // Once its data is being erased, not even what was captured before.
  const erased = { ...ended, isBeingErased: true };
  expect(asOf(erased, '2026-01-30T12:00:00-06:00', now)).toBe(erased);
  expect(() => authorize(erased, 'project.create')).toThrow('El borrado de los datos de esta empresa ya empezó');
});

test('what was captured without a signal before the plan ended is accepted for 30 days', () => {
  const ended = { role: 'admin' as const, projectIds: ['p'], userId: 'u', readOnlySince: '2026-01-31T00:00:00Z' };
  const at = (now: string, captured = '2026-01-30T12:00:00-06:00') => asOf(ended, captured, new Date(now)).readOnlySince;
  expect([at('2026-01-31T00:00:00Z'), at('2026-03-02T00:00:00Z'), at('2026-03-02T00:00:01Z')]).toEqual([undefined, undefined, ended.readOnlySince]);
  expect(at('2026-02-01T00:00:00Z', '2026-02-01T00:00:00Z')).toBe(ended.readOnlySince);
});
