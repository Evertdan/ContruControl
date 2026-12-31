
/** Categories of docs/modulos/05-finanzas.md, in the order in which people see them. */
export const expenseCategories = {
  materials: 'Materiales',
  labor: 'Mano de obra',
  tools: 'Equipos y herramienta',
  machinery_rental: 'Renta de maquinaria',
  fuel: 'Combustible',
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

export { approverOf, type Limits } from '../../shared/approval.ts';
