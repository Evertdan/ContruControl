import type { PaymentMethod } from '@/core/finance/domain/expense';
import type { TaxKind } from '@/core/shared/tax-kind';

export type Payable = {
  id: string; version: number; supplier_id: string; supplier: string; project_id: string | null; project_name: string | null; tax_kind: TaxKind | null; order_id: string | null; order_folio: string | null; due_date: string;
  subtotal_cents: number; tax_cents: number; total_cents: number; paid_cents: number; pending_cents: number; status: 'open' | 'partial' | 'paid' | 'cancelled';
};
/** `due` only comes while something is owed. */
export type ListedPayable = Payable & { due: 'overdue' | 'soon' | 'later' | null };
export type Payment = { id: string; version: number; paid_on: string; amount_cents: number; payment_method: PaymentMethod; transaction_id: string | null; cancelled_at: string | null; cancel_reason: string | null };
/** `fuel_tax_cents` is how much of its VAT is of fuel now. */
export type WholePayable = Payable & { fuel_tax_cents: number; payments: Payment[] };
