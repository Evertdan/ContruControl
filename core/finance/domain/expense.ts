import { requiredApprover } from '@/core/shared/money';
import type { Role } from '@/core/shared/permissions';

/** Categories of docs/modulos/05-finanzas.md, in the order in which people see them. */
export const expenseCategories = {
  materials: 'Materiales',
  labor: 'Mano de obra',
  tools: 'Equipos y herramienta',
  machinery_rental: 'Renta de maquinaria',
  transport: 'Transporte',
  permits: 'Permisos',
  services: 'Servicios',
  subcontracts: 'Subcontratos',
  other: 'Otros',
} as const;
export type ExpenseCategory = keyof typeof expenseCategories;
export const incomeCategories = { advance: 'Anticipo', estimate: 'Estimación', settlement: 'Finiquito', rental: 'Renta', other: 'Otros' } as const;
export type IncomeCategory = keyof typeof incomeCategories;

export const paymentMethods = { cash: 'Efectivo', transfer: 'Transferencia', debit_card: 'Tarjeta de débito', credit_card: 'Tarjeta de crédito', check: 'Cheque' } as const;
export type PaymentMethod = keyof typeof paymentMethods;

export type Limits = { auto_approve_limit_cents: number; manager_approve_limit_cents: number };

/**
 * Who has to approve an expense, or nobody. `otherToday` is what the same person already spent in
 * that project on the same date. A manager cannot approve what they captured, so it goes to the Admin.
 */
export function approverOf(role: Role | undefined, total: number, otherToday: number, limits: Limits): 'manager' | 'admin' | null {
  if (role === 'admin') return null;
  const needed = requiredApprover(BigInt(total), BigInt(otherToday), BigInt(limits.auto_approve_limit_cents), BigInt(limits.manager_approve_limit_cents));
  if (needed === 'none') return null;
  return role === 'manager' ? 'admin' : needed;
}
