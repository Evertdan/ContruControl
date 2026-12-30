import type { Tone } from '@/components/ui/badge';
import type { IconName } from '@/components/ui/icon';
import type { Photo } from '../photos';

export type ToolStatus = 'available' | 'in_use' | 'in_transit' | 'rented' | 'in_repair' | 'retired';
/** What was agreed only comes for who sees costs. */
export type Rental = { id: string; renter_name: string; starts_on: string; expected_return_on: string; is_late: boolean; rate_period?: 'day' | 'week' | 'month'; rate_cents?: number; receivable_id?: string; is_cancelled?: boolean; total_cents?: number; pending_cents?: number };
export type Tool = {
  id: string; version: number; code: string; name: string; serial_number: string | null; value_cents?: number; status: ToolStatus; location_id: string | null; location: string | null; location_kind: 'warehouse' | 'project' | null;
  responsible_employee_id: string | null; responsible: string | null; since: string; rental: Rental | null; photo_id?: string | null;
};
export type ToolEvent = { id: string; type: 'created' | 'transferred' | 'rented' | 'returned' | 'repair' | 'retired'; notes: string | null; retire_reason: RetireReason | null; at: string; author: string | null; from: string | null; to: string | null; responsible: string | null };
export type WholeTool = Tool & { photos: Photo[]; history: ToolEvent[] };

export const states: Record<ToolStatus, { tone: Tone; icon: IconName; label: string }> = {
  available: { tone: 'success', icon: 'check', label: 'Disponible' },
  in_use: { tone: 'info', icon: 'user', label: 'En uso' },
  in_transit: { tone: 'warning', icon: 'truck', label: 'En camino' },
  rented: { tone: 'neutral', icon: 'clock', label: 'Rentada' },
  in_repair: { tone: 'warning', icon: 'machine', label: 'En reparación' },
  retired: { tone: 'neutral', icon: 'close', label: 'Dada de baja' },
};
export const late = { tone: 'error', icon: 'warning', label: 'Renta vencida' } as const;
export const stateOf = ({ status, rental }: Tool) => (rental?.is_late ? late : states[status]);
export const whereIs = ({ status, location, rental }: Tool) => (rental ? `Rentada a ${rental.renter_name}` : (location ?? (status === 'retired' ? 'Fuera del inventario' : 'Sin lugar')));

export type RetireReason = 'wear' | 'breakage' | 'theft' | 'sale' | 'other';
export const reasons: Record<RetireReason, string> = { wear: 'Desgaste', breakage: 'Daño', theft: 'Robo o extravío', sale: 'Venta', other: 'Otro' };
/** `returned` is both the end of a rental and of a repair. */
const titles: Record<ToolEvent['type'], string> = { created: 'Alta', transferred: 'Traslado', repair: 'A reparación', rented: 'Renta', returned: 'Regreso', retired: 'Baja' };
export const titleOf = ({ type, retire_reason }: ToolEvent) => `${titles[type]}${retire_reason ? `: ${reasons[retire_reason].toLowerCase()}` : ''}`;
export const pathOf = ({ from, to }: ToolEvent) => (from && to && from !== to ? `De ${from} a ${to}` : (to ?? from));
