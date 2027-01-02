import { expect, test } from 'vitest';
import { approvalNotice, checkExpense, type ExpenseDraft, expenseOf } from './expense-draft.ts';

const draft: ExpenseDraft = { total: '3,480.00', category: 'machinery_rental', payment_method: 'cash', description: ' Renta de revolvedora ', occurred_on: '2026-01-27', project_id: 'p', budget_category_id: '', has_invoice: false };

test('a draft says what is missing before it is saved', () => {
  expect(checkExpense(draft, '2026-01-27', true)).toEqual({});
  expect(checkExpense({ ...draft, project_id: '' }, '2026-01-27', false)).toEqual({});
  expect(checkExpense({ ...draft, total: 'mucho', category: '', project_id: '', description: ' a ', occurred_on: '2026-01-28' }, '2026-01-27', true)).toEqual({
    total: 'Escribe cuánto pagaste, por ejemplo 1,250.00.', category: 'Elige una categoría.', project_id: 'Elige una obra.', description: 'Escribe al menos 3 letras.', occurred_on: 'La fecha no puede ser futura.',
  });
  expect(checkExpense({ ...draft, total: '0', occurred_on: '' }, '2026-01-27', true)).toEqual({ total: 'Escribe un monto mayor a cero.', occurred_on: 'Elige la fecha del gasto.' });
});

test('what is sent has cents and nothing empty', () => {
  expect(expenseOf('e', draft)).toEqual({ id: 'e', type: 'expense', total_cents: 3_480_00, category: 'machinery_rental', payment_method: 'cash', description: 'Renta de revolvedora', occurred_on: '2026-01-27', project_id: 'p', budget_category_id: null, has_invoice: false });
});

test('it says who will approve it, also for what adds up in a day', () => {
  const limits = { auto_approve_limit_cents: 2_000_00, manager_approve_limit_cents: 20_000_00 };
  const notice = (role: 'admin' | 'manager' | 'resident', total: number, before = 0, hasProject = true) => approvalNotice({ role, total, before, hasProject, limits });
  expect(notice('resident', 2_000_00)).toBeUndefined();
  expect(notice('resident', 3_480_00)).toBe('Pasa de $2,000. Lo autoriza tu gerente.');
  expect(notice('resident', 500_00, 1_800_00)).toBe('Con lo que ya registraste hoy o con esa fecha, pasa de $2,000. Lo autoriza tu gerente.');
  expect(notice('resident', 24_350_00)).toBe('Pasa de $20,000. Lo autoriza un administrador.');
  expect(notice('manager', 3_480_00)).toBe('Pasa de $2,000. Lo autoriza un administrador.');
  expect(notice('resident', 3_480_00, 0, false)).toBe('Pasa de $2,000. Lo autoriza un administrador.');
  expect(notice('admin', 99_000_00)).toBeUndefined();
});
