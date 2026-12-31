import type { Tone } from '@/components/ui/badge';
import type { IconName } from '@/components/ui/icon';
import type { PaymentMethod } from '@/core/finance/domain/expense';

/** No estimate returns this advance: the last one was already sent. */
export type LateAdvance = { estimate_id: string; folio: string; collected_cents: number; obstacle: 'project' | 'payments' | 'full' | null };
export type Account = {
  id: string; version: number; client_id: string | null; debtor_name: string; project_id: string | null; source_type: 'advance' | 'estimate' | 'asset_rental' | 'other'; description: string; due_date: string;
  subtotal_cents: number; tax_cents: number; total_cents: number; paid_cents: number; /** The part of `paid_cents` that is not money. */ withheld_cents: number; pending_cents: number; status: 'open' | 'partial' | 'paid' | 'cancelled';
};
/** `due` only comes while something is owed. */
export type ListedAccount = Account & { project_name: string | null; due: 'overdue' | 'soon' | 'later' | null };
export type Payment = { id: string; version: number; paid_on: string; amount_cents: number; withheld_cents: number; payment_method: PaymentMethod; transaction_id: string; cancelled_at: string | null; cancel_reason: string | null };
export type WholeAccount = Account & { payments: Payment[]; reminder: { message: string; url: string } | null; late_advance?: LateAdvance | null };

type State = { tone: Tone; icon: IconName; label: string };
const dues: Record<'overdue' | 'soon' | 'later', State> = {
  overdue: { tone: 'error', icon: 'warning', label: 'Vencida' },
  soon: { tone: 'warning', icon: 'clock', label: 'Próxima' },
  later: { tone: 'neutral', icon: 'check', label: 'Al corriente' },
};
const closed: Record<'paid' | 'cancelled', State> = { paid: { tone: 'success', icon: 'check', label: 'Pagada' }, cancelled: { tone: 'neutral', icon: 'close', label: 'Cancelada' } };
export const stateOf = ({ status, due }: Pick<ListedAccount, 'status' | 'due'>): State => (status === 'paid' || status === 'cancelled' ? closed[status] : dues[due ?? 'later']);
