import { approverOf, type Limits } from '../../shared/approval.ts';
import { centsOf, formatMxn } from '../../shared/money.ts';
import type { Role } from '../../shared/permissions.ts';

/** An expense as it is written in the form. */
export type ExpenseDraft = Record<'total' | 'category' | 'payment_method' | 'description' | 'occurred_on' | 'project_id' | 'budget_category_id', string> & { has_invoice: boolean };

/** What the phone can check by itself. The server checks it again, but without a signal that is too late to ask. */
export function checkExpense(draft: ExpenseDraft, today: string, needsProject: boolean): Partial<Record<keyof ExpenseDraft, string>> {
  const total = centsOf(draft.total);
  return {
    ...(total === undefined && { total: 'Escribe cuánto pagaste, por ejemplo 1,250.00.' }),
    ...(total === 0 && { total: 'Escribe un monto mayor a cero.' }),
    ...(!draft.category && { category: 'Elige una categoría.' }),
    ...(needsProject && !draft.project_id && { project_id: 'Elige una obra.' }),
    ...(draft.description.trim().length < 3 && { description: 'Escribe al menos 3 letras.' }),
    ...(!draft.occurred_on && { occurred_on: 'Elige la fecha del gasto.' }),
    ...(draft.occurred_on > today && { occurred_on: 'La fecha no puede ser futura.' }),
  };
}

/** What is sent, once it is right. */
export const expenseOf = (id: string, { total, description, project_id, budget_category_id, ...draft }: ExpenseDraft) => ({
  ...draft, id, type: 'expense', total_cents: centsOf(total)!, description: description.trim(), project_id: project_id || null, budget_category_id: budget_category_id || null,
});

type Asked = { role: Role; total: number; /** What this person already spent in that project with that date, or captured today. */ before: number; hasProject: boolean; limits: Limits };
/** Who will have to approve it, in words, or nothing. An Admin approves by saving. */
export function approvalNotice({ role, total, before, hasProject, limits }: Asked): string | undefined {
  const needed = approverOf(role, total, before, limits);
  if (!needed) return undefined;
  const limit = needed === 'admin' && role !== 'manager' ? limits.manager_approve_limit_cents : limits.auto_approve_limit_cents;
  const who = needed === 'admin' || !hasProject ? 'un administrador' : 'tu gerente';
  return `${total > limit ? 'Pasa' : 'Con lo que ya registraste hoy o con esa fecha, pasa'} de ${formatMxn(BigInt(limit)).replace('.00', '')}. Lo autoriza ${who}.`;
}
