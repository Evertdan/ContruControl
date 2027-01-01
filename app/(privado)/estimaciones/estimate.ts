import type { Tone } from '@/components/ui/badge';
import type { IconName } from '@/components/ui/icon';
import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import { toPercent } from '@/core/shared/percent';
import type { TaxKind } from '@/core/shared/tax-kind';

export type EstimateStatus = 'draft' | 'sent' | 'approved' | 'rejected' | 'paid' | 'cancelled';
/** The amounts do not come for a resident. */
export type Estimate = {
  id: string; version: number; folio: string | null; status: EstimateStatus; status_reason: string | null; sent_at: string | null; approved_at: string | null; created_by: string; project_id: string; issue_date: string; due_date: string; is_overdue: boolean; notes: string | null;
  subtotal_cents?: number; amortization_rate?: string; amortization_cents?: number; tax_kind?: TaxKind; tax_rate?: string; tax_cents?: number; total_cents?: number; signed_pdf_file_id?: string | null; receivable_id?: string | null;
  items: { budget_item_id: string; name: string; unit: string; category: string; quantity: string; budget_quantity: string; total_cents?: number }[];
  photos: { id: string; status?: string }[]; signatures: { party: 'client' | 'contractor'; signer_name: string; signed_at: string; signature_file_id: string }[];
};
/** A concept of the budget that is not complete. */
export type Open = { id: string; name: string; unit: string; category: string; quantity: string; estimated_quantity: string; pending_quantity: string; unit_price_cents?: number; total_price_cents?: number; estimated_cents?: number };
/** `contract` is before tax, like what was collected of it. */
export type Estimable = { items: Open[]; contract?: { total_cents: number; collected_cents: number; withheld_cents: number; pending_cents: number; estimated_cents: number }; tax_kind?: TaxKind; tax_rate?: string; rounding_cents?: number; advance?: { rate: string; collected_cents: number; withheld_cents: number; amortized_cents: number; pending_cents: number } };

export const money = (cents = 0) => formatMxn(BigInt(cents));
export const taxOf = (kind: TaxKind | undefined, rate: string) => (kind === 'exempt' ? 'Exento de IVA' : `IVA ${toPercent(rate)}%`);
export const statuses: Record<EstimateStatus, { tone: Tone; icon: IconName; label: string }> = {
  draft: { tone: 'neutral', icon: 'file', label: 'Borrador' },
  sent: { tone: 'info', icon: 'clock', label: 'Por firmar' },
  approved: { tone: 'warning', icon: 'clock', label: 'Por cobrar' },
  rejected: { tone: 'error', icon: 'warning', label: 'Rechazada' },
  paid: { tone: 'success', icon: 'check', label: 'Pagada' },
  cancelled: { tone: 'neutral', icon: 'close', label: 'Cancelada' },
};
type Dated = { status: EstimateStatus; is_overdue: boolean; due_date: string };
/** What the list and the detail say of one. The server knows what day it is at the company. */
export const stateOf = ({ status, is_overdue }: Omit<Dated, 'due_date'>) => (is_overdue ? { tone: 'error', icon: 'warning', label: 'Vencida' } as const : statuses[status]);
/** Until it is approved there is nothing to collect, so its date is not a due date yet. */
export const dueOf = ({ status, is_overdue, due_date }: Dated) => (status === 'approved' ? `${is_overdue ? 'venció' : 'vence'} el ${formatDay(due_date)}` : undefined);
