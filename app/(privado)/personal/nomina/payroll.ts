import type { Tone } from '@/components/ui/badge';
import type { IconName } from '@/components/ui/icon';
import type { Pay } from '@/core/people/domain/payroll';
import type { Holidays, ReceiptLine } from '@/core/people/domain/receipt';
import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';

export type PeriodStatus = 'draft' | 'closed' | 'paid' | 'cancelled';
export type Period = { id: string; version: number; project_id: string | null; project_name: string | null; starts_on: string; ends_on: string; status: PeriodStatus };
export type Payslip = { id: string | null; employee_id: string; name: string; category: string; missing_days: string[]; pay: Pay | null; signed_at: string | null; paid_at: string | null; /** Only in a draft. */ differences?: ReceiptLine[]; holidays?: Holidays; /** The ones that were worked, from 2027. */ sundays?: string[] };
export type Payroll = Period & { employees: Payslip[]; net_cents: number; /** Only in a draft: it goes back when closing. */ seen?: string; /** Nobody said if some wage includes the rest: it cannot be closed. */ needs_rest_answer?: true };

export const money = (cents: number) => formatMxn(BigInt(cents));
export const statuses: Record<PeriodStatus, { tone: Tone; icon: IconName; label: string }> = {
  draft: { tone: 'info', icon: 'clock', label: 'Por cerrar' },
  closed: { tone: 'warning', icon: 'clock', label: 'Por pagar' },
  paid: { tone: 'success', icon: 'check', label: 'Pagada' },
  cancelled: { tone: 'neutral', icon: 'close', label: 'Cancelada' },
};
export const spanOf = ({ starts_on, ends_on }: Pick<Period, 'starts_on' | 'ends_on'>) => `${formatDay(starts_on)} al ${formatDay(ends_on)}`;
export const whereOf = ({ project_name }: Pick<Period, 'project_name'>) => project_name ?? 'Todas las obras';
